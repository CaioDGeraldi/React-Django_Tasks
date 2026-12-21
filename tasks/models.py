from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models, transaction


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
    def create_personal(cls, user):
        space = cls.objects.create(name="Pessoal", personal=True)
        Membership.objects.create(space=space, user=user, role=Membership.Role.OWNER)
        space.statuses.create(name="A fazer", position=1, completes=False)
        space.statuses.create(name="Feito", position=2, completes=True)
        space.lists.create(name="Minhas tarefas")
        return space

    def invite(self, user):
        if self.personal:
            raise ValidationError("O espaço pessoal não aceita convites.")
        Membership.objects.create(space=self, user=user, role=Membership.Role.MEMBER)

    def is_owner(self, user):
        return self.memberships.filter(user=user, role=Membership.Role.OWNER).exists()

    def first_status(self, completes):
        return self.statuses.filter(completes=completes).first()

    def first_list(self):
        return self.lists.first()


class Membership(models.Model):
    class Role(models.TextChoices):
        OWNER = "owner", "Dono"
        MEMBER = "member", "Participante"

    space = models.ForeignKey(
        Space, on_delete=models.CASCADE, related_name="memberships"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="memberships"
    )
    role = models.CharField(max_length=10, choices=Role.choices)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["space", "user"], name="one_membership_per_space"
            )
        ]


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

    class Meta:
        ordering = [
            models.F("due_date").asc(nulls_last=True),
            models.F("due_time").asc(nulls_first=True),
            "-id",
        ]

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

    def set_done(self, done):
        self.status = self.space.first_status(completes=done)
        self.save(update_fields=["status"])


class Step(models.Model):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="steps")
    title = models.CharField(max_length=200)
    done = models.BooleanField(default=False)

    class Meta:
        ordering = ["id"]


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
