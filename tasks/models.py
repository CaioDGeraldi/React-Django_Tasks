import secrets
from datetime import timedelta

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models, transaction
from django.utils import timezone


class Space(models.Model):
    name = models.CharField(max_length=80)
    personal = models.BooleanField(default=False)
    location_enabled = models.BooleanField(default=True)
    duration_enabled = models.BooleanField(default=True)
    tags_enabled = models.BooleanField(default=True)
    members = models.ManyToManyField(
        settings.AUTH_USER_MODEL, through="Membership", related_name="spaces"
    )

    @classmethod
    @transaction.atomic
    def create_for(cls, user, name="Pessoal", personal=True):
        space = cls.objects.create(name=name, personal=personal)
        Membership.objects.create(space=space, user=user, role=Membership.Role.OWNER)
        space.statuses.create(name="A fazer", position=1, completes=False)
        space.statuses.create(name="Feito", position=2, completes=True)
        space.lists.create(name="Minhas tarefas")
        if not personal:
            space.events.create(author=user, kind=SpaceEvent.Kind.CREATED)
        return space

    @classmethod
    def create_personal(cls, user):
        return cls.create_for(user)

    def invite(self, author, role):
        if self.personal:
            raise ValidationError("O espaço pessoal não aceita convites.")
        invitation = self.invitations.create(
            role=role,
            created_by=author,
            expires_at=timezone.now() + Invitation.VALID_FOR,
        )
        self.events.create(
            author=author, kind=SpaceEvent.Kind.INVITE_CREATED, role=role
        )
        return invitation

    def role_of(self, user):
        membership = self.memberships.filter(user=user).first()
        return membership and membership.role

    def is_owner(self, user):
        return self.role_of(user) == Membership.Role.OWNER

    def can_edit(self, user):
        return self.role_of(user) in Membership.EDITORS

    def editors(self):
        return self.members.model.objects.filter(
            memberships__space=self, memberships__role__in=Membership.EDITORS
        ).order_by("username")

    @transaction.atomic
    def delete(self, *args, **kwargs):
        Task.objects.filter(task_list__space=self).delete()
        return super().delete(*args, **kwargs)

    def first_status(self, completes):
        return self.statuses.filter(completes=completes).first()

    def first_list(self):
        return self.lists.first()


class Membership(models.Model):
    class Role(models.TextChoices):
        OWNER = "owner", "Dono"
        MEMBER = "member", "Membro"
        READER = "reader", "Leitor"

    EDITORS = (Role.OWNER, Role.MEMBER)

    space = models.ForeignKey(
        Space, on_delete=models.CASCADE, related_name="memberships"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="memberships"
    )
    role = models.CharField(max_length=10, choices=Role.choices)

    class Meta:
        ordering = ["user__username"]
        constraints = [
            models.UniqueConstraint(
                fields=["space", "user"], name="one_membership_per_space"
            )
        ]

    def is_last_owner(self):
        return (
            self.role == self.Role.OWNER
            and not self.space.memberships.filter(role=self.Role.OWNER)
            .exclude(pk=self.pk)
            .exists()
        )

    @transaction.atomic
    def change_role(self, role, author):
        if role != self.role and self.is_last_owner():
            raise ValidationError(
                "Esta é a única pessoa dona. Torne outra pessoa dona antes."
            )
        self.role = role
        self.save(update_fields=["role"])
        if role == self.Role.READER:
            self.unassign(author, Task.objects.filter(status__completes=False))
        self.space.events.create(
            author=author,
            kind=SpaceEvent.Kind.ROLE_CHANGED,
            subject=self.user,
            role=role,
        )

    @transaction.atomic
    def leave(self, author):
        if self.is_last_owner():
            raise ValidationError(
                "Você é a única pessoa dona. Torne outra pessoa dona ou exclua o espaço."
            )
        self.unassign(author, Task.objects.all())
        self.delete()
        if author == self.user:
            self.space.events.create(author=author, kind=SpaceEvent.Kind.LEFT)
        else:
            self.space.events.create(
                author=author, kind=SpaceEvent.Kind.REMOVED, subject=self.user
            )

    def unassign(self, author, tasks):
        for task in tasks.filter(task_list__space=self.space, assignees=self.user):
            before = task.values()
            task.assignees.remove(self.user)
            task.record_changes(author, before)


class Status(models.Model):
    space = models.ForeignKey(Space, on_delete=models.CASCADE, related_name="statuses")
    name = models.CharField(max_length=40)
    position = models.PositiveIntegerField()
    completes = models.BooleanField(default=False)

    class Meta:
        ordering = ["position", "id"]

    def keeps_both_kinds(self, completes=None, deleting=False):
        others = self.space.statuses.exclude(pk=self.pk)
        kinds = set(others.values_list("completes", flat=True))
        if not deleting:
            kinds.add(self.completes if completes is None else completes)
        return kinds == {True, False}

    def can_be_deleted(self):
        return not self.tasks.exists() and self.keeps_both_kinds(deleting=True)

    def previous(self):
        ordered = list(self.space.statuses.all())
        index = ordered.index(self)
        return ordered[index - 1] if index else None

    def place_after(self, previous):
        ordered = [s for s in self.space.statuses.all() if s.pk != self.pk]
        index = ordered.index(previous) + 1 if previous else 0
        ordered.insert(index, self)
        for position, status in enumerate(ordered, start=1):
            Status.objects.filter(pk=status.pk).update(position=position)

    def delete(self, *args, **kwargs):
        if self.tasks.exists():
            raise ValidationError(
                "Esta situação tem tarefas. Mova as tarefas antes de excluir."
            )
        if not self.keeps_both_kinds(deleting=True):
            raise ValidationError(
                "O espaço precisa de uma situação que conclui e uma que não conclui."
            )
        return super().delete(*args, **kwargs)


class TaskList(models.Model):
    class Color(models.TextChoices):
        AMBER = "amber", "Âmbar"
        GREEN = "green", "Verde"
        BLUE = "blue", "Azul"
        PINK = "pink", "Rosa"
        LILAC = "lilac", "Lilás"
        ORANGE = "orange", "Laranja"

    space = models.ForeignKey(Space, on_delete=models.CASCADE, related_name="lists")
    name = models.CharField(max_length=60)
    color = models.CharField(max_length=10, choices=Color.choices, default=Color.AMBER)

    class Meta:
        ordering = ["name", "id"]

    def delete(self, *args, **kwargs):
        if self.space.lists.count() == 1:
            raise ValidationError("O espaço precisa de pelo menos uma lista.")
        return super().delete(*args, **kwargs)


class Task(models.Model):
    class Priority(models.TextChoices):
        NONE = "none", "Nenhuma"
        LOW = "low", "Baixa"
        MEDIUM = "medium", "Média"
        HIGH = "high", "Alta"

    task_list = models.ForeignKey(
        TaskList, on_delete=models.CASCADE, related_name="tasks"
    )
    status = models.ForeignKey(Status, on_delete=models.PROTECT, related_name="tasks")
    title = models.CharField(max_length=200)
    priority = models.CharField(
        max_length=10, choices=Priority.choices, default=Priority.NONE
    )
    due_date = models.DateField(null=True, blank=True)
    due_time = models.TimeField(null=True, blank=True)
    start_date = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True)
    location = models.CharField(max_length=200, blank=True)
    duration_minutes = models.PositiveIntegerField(null=True, blank=True)
    tags = models.JSONField(default=list, blank=True)
    assignees = models.ManyToManyField(
        settings.AUTH_USER_MODEL, blank=True, related_name="assigned_tasks"
    )
    board_position = models.PositiveIntegerField(default=0)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = [
            models.F("due_date").asc(nulls_last=True),
            models.F("due_time").asc(nulls_first=True),
            "-id",
        ]

    @classmethod
    def from_db(cls, db, field_names, values):
        task = super().from_db(db, field_names, values)
        task.saved_status_id = task.status_id
        return task

    def save(self, *args, **kwargs):
        if self.status_id != getattr(self, "saved_status_id", None):
            self.go_to_end_of_status()
            if kwargs.get("update_fields") is not None:
                kwargs["update_fields"] = {
                    *kwargs["update_fields"],
                    "board_position",
                    "completed_at",
                }
        super().save(*args, **kwargs)
        self.saved_status_id = self.status_id

    def go_to_end_of_status(self):
        last = self.status.tasks.exclude(pk=self.pk).aggregate(
            models.Max("board_position")
        )["board_position__max"]
        self.board_position = (last or 0) + 1
        self.completed_at = timezone.now() if self.status.completes else None

    @transaction.atomic
    def place_on_board(self, author, status, after):
        if status != self.status:
            before = self.values()
            self.status = status
            self.save(update_fields=["status"])
            self.record_changes(author, before)
        column = list(
            status.tasks.exclude(pk=self.pk).order_by("board_position", "id")
        )
        column.insert(column.index(after) + 1 if after else 0, self)
        for position, task in enumerate(column, start=1):
            Task.objects.filter(pk=task.pk).update(board_position=position)

    @property
    def space(self):
        return self.task_list.space

    @property
    def done(self):
        return self.status.completes

    def clean(self):
        if self.due_time and not self.due_date:
            raise ValidationError(
                {"due_time": "Escolha o vencimento para pôr um horário."}
            )
        if self.start_date and self.due_date and self.start_date > self.due_date:
            raise ValidationError({"start_date": "Escolha um início até o vencimento."})

    def assignee_names(self):
        return ", ".join(sorted(user.get_username() for user in self.assignees.all()))

    def values(self):
        return {
            "title": self.title,
            "task_list": self.task_list.name,
            "status": self.status.name,
            "priority": self.get_priority_display(),
            "start_date": self.start_date and self.start_date.strftime("%d/%m/%Y"),
            "due_date": self.due_date and self.due_date.strftime("%d/%m/%Y"),
            "due_time": self.due_time and self.due_time.strftime("%H:%M"),
            "notes": self.notes,
            "location": self.location,
            "duration_minutes": duration_text(self.duration_minutes),
            "tags": ", ".join(self.tags),
            "assignees": self.assignee_names(),
        }

    def record_changes(self, author, before):
        TaskChange.objects.bulk_create(
            TaskChange(
                task=self,
                author=author,
                field=field,
                before=before[field] or "",
                after=after or "",
            )
            for field, after in self.values().items()
            if after != before[field]
        )

    def set_done(self, done):
        self.status = self.space.first_status(completes=done)
        self.save(update_fields=["status"])


def duration_text(minutes):
    hours, rest = divmod(minutes or 0, 60)
    return " ".join(
        part for part in [hours and f"{hours} h", rest and f"{rest} min"] if part
    )


class TaskChange(models.Model):
    FIELD_NAMES = {
        "title": "o título",
        "task_list": "a lista",
        "status": "a situação",
        "priority": "a prioridade",
        "start_date": "o início",
        "due_date": "o vencimento",
        "due_time": "o horário",
        "notes": "as anotações",
        "location": "o local",
        "duration_minutes": "a duração",
        "tags": "as etiquetas",
    }

    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="changes")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    created_at = models.DateTimeField(default=timezone.now)
    field = models.CharField(max_length=40)
    before = models.TextField(blank=True)
    after = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def description(self):
        if self.field == "assignees":
            before, after = (
                set(filter(None, names.split(", ")))
                for names in (self.before, self.after)
            )
            parts = [
                *(f"pôs {name} como responsável" for name in sorted(after - before)),
                *(f"tirou {name} dos responsáveis" for name in sorted(before - after)),
            ]
            return " e ".join(parts)
        name = self.FIELD_NAMES[self.field]
        if not self.before:
            return f"definiu {name} como “{self.after}”"
        if not self.after:
            return f"tirou {name} “{self.before}”"
        return f"mudou {name} de “{self.before}” para “{self.after}”"


class Comment(models.Model):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="comments")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    created_at = models.DateTimeField(default=timezone.now)
    text = models.TextField(max_length=2000)

    class Meta:
        ordering = ["created_at", "id"]


class Step(models.Model):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="steps")
    title = models.CharField(max_length=200)
    done = models.BooleanField(default=False)

    class Meta:
        ordering = ["id"]


def invitation_token():
    return secrets.token_urlsafe(24)


class Invitation(models.Model):
    VALID_FOR = timedelta(days=7)

    space = models.ForeignKey(
        Space, on_delete=models.CASCADE, related_name="invitations"
    )
    token = models.CharField(max_length=40, unique=True, default=invitation_token)
    role = models.CharField(max_length=10, choices=Membership.Role.choices)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    created_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()
    used_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="+",
    )
    canceled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def problem_for(self, user):
        if self.canceled_at:
            return "Este convite foi cancelado. Peça um novo a quem convidou."
        if self.used_by_id:
            return "Este convite já foi usado. Peça um novo a quem convidou."
        if self.expires_at <= timezone.now():
            return "Este convite venceu. Peça um novo a quem convidou."
        if self.space.memberships.filter(user=user).exists():
            return "Você já participa deste espaço."
        return None

    @transaction.atomic
    def accept(self, user):
        locked = Invitation.objects.select_for_update().get(pk=self.pk)
        problem = locked.problem_for(user)
        if problem:
            raise ValidationError(problem)
        self.used_by = locked.used_by = user
        locked.save(update_fields=["used_by"])
        Membership.objects.create(space=self.space, user=user, role=self.role)
        self.space.events.create(
            author=user, kind=SpaceEvent.Kind.JOINED, role=self.role
        )

    def cancel(self, author):
        self.canceled_at = timezone.now()
        self.save(update_fields=["canceled_at"])
        self.space.events.create(
            author=author, kind=SpaceEvent.Kind.INVITE_CANCELED, role=self.role
        )


class SpaceEvent(models.Model):
    class Kind(models.TextChoices):
        CREATED = "created"
        INVITE_CREATED = "invite_created"
        INVITE_CANCELED = "invite_canceled"
        JOINED = "joined"
        ROLE_CHANGED = "role_changed"
        REMOVED = "removed"
        LEFT = "left"

    space = models.ForeignKey(Space, on_delete=models.CASCADE, related_name="events")
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    created_at = models.DateTimeField(default=timezone.now)
    kind = models.CharField(max_length=20, choices=Kind.choices)
    subject = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="+",
    )
    role = models.CharField(max_length=10, choices=Membership.Role.choices, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def description(self):
        role = self.get_role_display()
        subject = self.subject and self.subject.get_username()
        return {
            self.Kind.CREATED: "criou o espaço",
            self.Kind.INVITE_CREATED: f"gerou um convite de {role}",
            self.Kind.INVITE_CANCELED: f"cancelou um convite de {role}",
            self.Kind.JOINED: f"entrou como {role} por um convite",
            self.Kind.ROLE_CHANGED: f"mudou o papel de {subject} para {role}",
            self.Kind.REMOVED: f"removeu {subject} do espaço",
            self.Kind.LEFT: "saiu do espaço",
        }[self.kind]


class Preferences(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="preferences"
    )
    theme = models.CharField(max_length=10, default="system")
    text_size = models.CharField(max_length=5, default="100")
    color_vision = models.CharField(max_length=15, default="default")
    guidance_mode = models.CharField(max_length=10, default="adaptive")
    completions = models.JSONField(default=list, blank=True)
    menu_collapsed = models.BooleanField(default=False)
    shortcuts = models.JSONField(default=list, blank=True)
    active_space = models.ForeignKey(
        Space, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
