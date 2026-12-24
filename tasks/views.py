import calendar
import json
from datetime import date, time, timedelta

from django.contrib import messages
from django.contrib.auth import login, logout
from django.contrib.auth.decorators import login_not_required
from django.core.exceptions import BadRequest, PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import Max
from django.forms import model_to_dict
from django.http import Http404
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.http import require_GET, require_POST
from inertia import render

from .forms import (
    LoginForm,
    RegisterForm,
    TaskCreateForm,
    TaskForm,
    TaskListForm,
    read_entry,
    sorted_by_name,
    without_accents,
)
from .models import (
    Comment,
    Invitation,
    Membership,
    Preferences,
    Space,
    Status,
    Step,
    Task,
    TaskList,
)

HOME_GROUP_SIZE = 5

PRIORITY_FILTERS = {
    "alta": Task.Priority.HIGH,
    "media": Task.Priority.MEDIUM,
    "baixa": Task.Priority.LOW,
    "nenhuma": Task.Priority.NONE,
}

FILTER_KEYS = ["busca", "lista", "situacao", "prioridade", "vencimento", "responsavel"]

OWNER = [Membership.Role.OWNER]

BOARD_DONE_DAYS = 14

COMMENT_LIMIT = Comment._meta.get_field("text").max_length


def payload(request):
    if request.content_type != "application/json":
        return request.POST
    try:
        data = json.loads(request.body or "{}")
    except ValueError as error:
        raise BadRequest from error
    if not isinstance(data, dict):
        raise BadRequest
    return data


def first_errors(form):
    return {field: errors[0] for field, errors in form.errors.items()}


def safe(request, target):
    allowed = url_has_allowed_host_and_scheme(
        target, allowed_hosts={request.get_host()}
    )
    return target if target and allowed else None


def back(request, errors=None):
    if errors:
        request.session["errors"] = errors
    return redirect(safe(request, request.headers.get("Referer", "")) or "/")


def active_space(user):
    chosen = preferences_of(user).active_space
    if chosen and chosen.memberships.filter(user=user).exists():
        return chosen
    return user.spaces.order_by("-personal", "id").first()


def editable_active_space(user):
    space = active_space(user)
    if not space.can_edit(user):
        raise PermissionDenied
    return space


def tasks_of(user):
    return Task.objects.filter(task_list__space__members=user).select_related(
        "status", "task_list__space"
    )


def editable_task(user, task_id):
    task = get_object_or_404(tasks_of(user), pk=task_id)
    if not task.space.can_edit(user):
        raise PermissionDenied
    return task


def space_of(user, space_id, roles=Membership.Role.values, team=False):
    space = get_object_or_404(Space, pk=space_id, members=user)
    if team and space.personal:
        raise Http404
    if space.role_of(user) not in roles:
        raise PermissionDenied
    return space


def owned_space(user, space_id):
    return space_of(user, space_id, OWNER)


def space_props(space):
    return {"id": space.id, "name": space.name}


def moment(value):
    return timezone.localtime(value)


def shown_moment(value):
    return moment(value).strftime("%d/%m/%Y, às %H:%M")


def history_entries(records):
    return [
        {
            "id": str(record.id),
            "who": record.author.get_username(),
            "what": record.description(),
            "when": moment(record.created_at).isoformat(timespec="seconds"),
        }
        for record in records
    ]


def people_options(space):
    return [
        {"value": str(user.id), "label": user.get_username()}
        for user in space.editors()
    ]


def list_options(space):
    return [{"value": str(item.id), "label": item.name} for item in space.lists.all()]


def status_options(space):
    return [{"value": str(s.id), "label": s.name} for s in space.statuses.all()]


def color_options():
    return [{"value": value, "label": label} for value, label in TaskList.Color.choices]


def task_row(task, today):
    return {
        "id": task.id,
        "title": task.title,
        "done": task.done,
        "listName": task.task_list.name,
        "listColor": task.task_list.color,
        "statusName": task.status.name,
        "priority": task.priority,
        "dueDate": task.due_date and task.due_date.isoformat(),
        "dueTime": task.due_time and task.due_time.strftime("%H:%M"),
        "overdue": bool(task.due_date and task.due_date < today and not task.done),
        "assignees": task.assignee_names(),
    }


def task_detail(task):
    space = task.space
    detail = {
        "id": task.id,
        "title": task.title,
        "done": task.done,
        "listId": task.task_list_id,
        "listName": task.task_list.name,
        "listColor": task.task_list.color,
        "statusId": task.status_id,
        "statusName": task.status.name,
        "priority": task.priority,
        "dueDate": task.due_date and task.due_date.isoformat(),
        "dueTime": task.due_time and task.due_time.strftime("%H:%M"),
        "startDate": task.start_date and task.start_date.isoformat(),
        "notes": task.notes,
        "assigneeIds": [str(user.id) for user in task.assignees.all()],
        "assignees": task.assignee_names(),
        "steps": [
            {"id": s.id, "title": s.title, "done": s.done} for s in task.steps.all()
        ],
    }
    if space.location_enabled:
        detail["location"] = task.location
    if space.duration_enabled:
        detail["durationMinutes"] = task.duration_minutes
    if space.tags_enabled:
        detail["tags"] = task.tags
    return detail


def matches(task, query):
    texts = [task.title] + (task.tags if task.space.tags_enabled else [])
    return any(query in without_accents(text) for text in texts)


def filtered_tasks(space, filters, today):
    tasks = (
        Task.objects.filter(task_list__space=space)
        .select_related("status", "task_list__space")
        .prefetch_related("assignees")
    )
    if filters["responsavel"].isdigit():
        tasks = tasks.filter(assignees=filters["responsavel"])
    status = filters["situacao"]
    if status == "":
        tasks = tasks.filter(status__completes=False)
    elif status == "concluidas":
        tasks = tasks.filter(status__completes=True)
    elif status.isdigit():
        tasks = tasks.filter(status_id=status)
    if filters["lista"].isdigit():
        tasks = tasks.filter(task_list_id=filters["lista"])
    if filters["prioridade"] in PRIORITY_FILTERS:
        tasks = tasks.filter(priority=PRIORITY_FILTERS[filters["prioridade"]])
    due = filters["vencimento"]
    if due == "atrasadas":
        tasks = tasks.filter(due_date__lt=today)
    elif due == "hoje":
        tasks = tasks.filter(due_date=today)
    elif due == "com-data":
        tasks = tasks.exclude(due_date=None)
    elif due == "sem-data":
        tasks = tasks.filter(due_date=None)
    if filters["busca"]:
        query = without_accents(filters["busca"])
        return [task for task in tasks if matches(task, query)]
    return list(tasks)


def board_cards(tasks, today):
    done_since = timezone.now() - timedelta(days=BOARD_DONE_DAYS)
    shown = [
        task
        for task in tasks
        if not task.done or (task.completed_at and task.completed_at >= done_since)
    ]
    shown.sort(key=lambda task: (task.board_position, task.id))
    return [
        task_row(task, today) | {"statusId": str(task.status_id)} for task in shown
    ]


def calendar_events(tasks, month_start):
    month_end = month_start.replace(
        day=calendar.monthrange(month_start.year, month_start.month)[1]
    )
    events = []
    for task in tasks:
        first = task.start_date or task.due_date
        last = task.due_date or task.start_date
        if first and not task.done and first <= month_end and last >= month_start:
            events.append(task)
    events.sort(key=lambda t: (t.due_time is not None, t.due_time or time.min, t.id))
    return [
        {
            "id": str(t.id),
            "title": t.title,
            "start": (t.start_date or t.due_date).isoformat(),
            "end": t.due_date.isoformat()
            if t.start_date and t.due_date and t.start_date != t.due_date
            else None,
            "time": t.due_time.strftime("%H:%M") if t.due_time else "Dia todo",
        }
        for t in events
    ]


def next_page(request, data):
    return safe(request, str(data.get("next") or "")) or "home"


@login_not_required
def login_view(request):
    if request.method == "POST":
        data = payload(request)
        form = LoginForm(request, data=data)
        if form.is_valid():
            login(request, form.get_user())
            return redirect(next_page(request, data))
        return back(request, first_errors(form))
    return render(request, "Login", {"next": safe(request, request.GET.get("next"))})


@login_not_required
def register_view(request):
    if request.method == "POST":
        data = payload(request)
        form = RegisterForm(data)
        if form.is_valid():
            with transaction.atomic():
                user = form.save()
                Space.create_personal(user)
            login(request, user)
            return redirect(next_page(request, data))
        return back(request, first_errors(form))
    return render(
        request, "Register", {"next": safe(request, request.GET.get("next"))}
    )


@require_POST
def logout_view(request):
    logout(request)
    return redirect("login")


@require_GET
def root(request):
    return redirect("home")


@require_GET
def home_view(request):
    today = timezone.localdate()
    space = active_space(request.user)
    pending = (
        Task.objects.filter(task_list__space=space, status__completes=False)
        .select_related("status", "task_list")
        .prefetch_related("assignees")
    )

    def group(tasks):
        return [task_row(task, today) for task in tasks[:HOME_GROUP_SIZE]]

    props = {
        "canEdit": space.can_edit(request.user),
        "overdue": group(pending.filter(due_date__lt=today)),
        "dueToday": group(pending.filter(due_date=today)),
        "important": group(pending.filter(priority=Task.Priority.HIGH)),
    }
    if not space.personal:
        props["assignedToMe"] = group(pending.filter(assignees=request.user))
        props["userId"] = request.user.id
    return render(request, "Home", props)


@require_GET
def tasks_view(request):
    space = active_space(request.user)
    today = timezone.localdate()
    filters = {key: request.GET.get(key, "").strip() for key in FILTER_KEYS}
    board = request.GET.get("visao") == "quadro"
    shown_filters = filters | {"situacao": "todas"} if board else filters
    tasks = filtered_tasks(space, shown_filters, today)
    props = {
        "filters": filters,
        "lists": list_options(space),
        "statuses": status_options(space),
        "hasTasks": Task.objects.filter(task_list__space=space).exists(),
        "canEdit": space.can_edit(request.user),
        "people": None if space.personal else people_options(space),
    }
    if board:
        props |= {
            "view": "board",
            "canMoveColumns": space.is_owner(request.user),
            "columns": [
                {"id": str(s.id), "title": s.name, "completes": s.completes}
                for s in space.statuses.all()
            ],
            "cards": board_cards(tasks, today),
        }
    elif request.GET.get("visao") == "calendario":
        try:
            month_start = date.fromisoformat(request.GET.get("mes", "") + "-01")
        except ValueError:
            month_start = today.replace(day=1)
        props |= {
            "view": "calendar",
            "month": month_start.strftime("%Y-%m"),
            "events": calendar_events(tasks, month_start),
        }
    else:
        props |= {"view": "table", "tasks": [task_row(t, today) for t in tasks]}
    return render(request, "Tasks", props)


@require_POST
def create_task(request):
    space = editable_active_space(request.user)
    form = TaskCreateForm(
        payload(request),
        instance=Task(status=space.first_status(completes=False)),
        space=space,
    )
    if not form.is_valid():
        return back(request, first_errors(form))
    form.save()
    complete_guidance(request.user, "task-created")
    messages.success(request, "Tarefa criada")
    return back(request)


@require_GET
def entry_view(request):
    space = editable_active_space(request.user)
    return render(
        request,
        "Entry",
        {
            "lists": [
                {"id": item.id, "name": item.name, "color": item.color}
                for item in sorted_by_name(space.lists.all())
            ],
            "people": None
            if space.personal
            else [user.get_username() for user in space.editors()],
            "created": request.session.pop("created_task", None),
        },
    )


@require_POST
def create_entry_task(request):
    space = editable_active_space(request.user)
    data = payload(request)
    last_list_id = str(data.get("list") or "")
    last_list = last_list_id.isdigit() and space.lists.filter(pk=last_list_id).first()
    today = timezone.localdate()
    try:
        entry = read_entry(str(data.get("text") or ""), space, today, last_list)
    except ValidationError as error:
        return back(request, {"entry": error.messages[0]})
    form = TaskCreateForm(
        {
            "title": entry["title"],
            "task_list": entry["task_list"].id,
            "due_date": entry["due_date"],
            "priority": entry["priority"],
        },
        instance=Task(
            status=space.first_status(completes=False), due_time=entry["due_time"]
        ),
        space=space,
    )
    if not form.is_valid():
        return back(request, {"entry": next(iter(first_errors(form).values()))})
    with transaction.atomic():
        task = form.save()
        task.assignees.set(entry["assignees"])
    complete_guidance(request.user, "task-created")
    request.session["created_task"] = task_row(task, today) | {
        "listId": task.task_list_id
    }
    return back(request)


@require_POST
def move_on_board(request, task_id):
    task = editable_task(request.user, task_id)
    data = payload(request)
    status_id, after_id = (str(data.get(key) or "") for key in ("status", "after"))
    status = status_id.isdigit() and task.space.statuses.filter(pk=status_id).first()
    after = after_id.isdigit() and status and (
        status.tasks.exclude(pk=task.pk).filter(pk=after_id).first()
    )
    if not status or (after_id and not after):
        return back(request, {"board": "A tarefa não foi movida."})
    task.place_on_board(request.user, status, after or None)
    return back(request)


@require_GET
def task_view(request, task_id):
    task = get_object_or_404(tasks_of(request.user), pk=task_id)
    space = task.space
    choose_space(request.user, space)
    team = not space.personal
    moderates = space.is_owner(request.user)
    return render(
        request,
        "Task",
        {
            "task": task_detail(task),
            "lists": list_options(space),
            "statuses": status_options(space),
            "canEdit": space.can_edit(request.user),
            "people": people_options(space) if team else None,
            "comments": [
                {
                    "id": comment.id,
                    "author": comment.author.get_username(),
                    "text": comment.text,
                    "date": moment(comment.created_at).date().isoformat(),
                    "time": moment(comment.created_at).strftime("%H:%M"),
                    "own": comment.author == request.user,
                    "deletable": moderates or comment.author == request.user,
                }
                for comment in task.comments.select_related("author")
            ]
            if team
            else None,
            "history": history_entries(task.changes.select_related("author")),
        },
    )


def chosen_assignees(space, value):
    ids = {str(item) for item in value} if isinstance(value, list) else None
    people = space.editors().filter(pk__in=[i for i in ids or [] if i.isdigit()])
    if space.personal or ids is None or len(people) != len(ids):
        raise ValidationError("Escolha só pessoas que são Membro ou Dono.")
    return people


@require_POST
def update_task(request, task_id):
    task = editable_task(request.user, task_id)
    before = task.values()
    sent = payload(request)
    data = {**model_to_dict(task, fields=TaskForm.Meta.fields), **sent}
    form = TaskForm(data, instance=task, space=task.space)
    if not form.is_valid():
        return back(request, first_errors(form))
    try:
        assignees = "assignees" in sent and chosen_assignees(
            task.space, sent["assignees"]
        )
    except ValidationError as error:
        return back(request, {"assignees": error.messages[0]})
    with transaction.atomic():
        form.save()
        if assignees is not False:
            task.assignees.set(assignees)
        task.record_changes(request.user, before)
    messages.success(request, "Tarefa salva")
    return back(request)


def change_status(task, author, done=None, status=None):
    before = task.values()
    if status is None:
        task.set_done(done)
    else:
        task.status = status
        task.save(update_fields=["status"])
    task.record_changes(author, before)


@require_POST
def complete_task(request, task_id, done):
    task = editable_task(request.user, task_id)
    change_status(task, request.user, done=done)
    if done:
        complete_guidance(request.user, "task-completed")
    messages.success(request, "Tarefa concluída" if done else "Tarefa reaberta")
    return back(request)


@require_POST
def delete_task(request, task_id):
    editable_task(request.user, task_id).delete()
    messages.success(request, "Tarefa excluída")
    return redirect("tasks")


def selected_tasks(request, data):
    ids = data.get("ids")
    if not isinstance(ids, list):
        raise BadRequest
    return Task.objects.filter(
        task_list__space=editable_active_space(request.user),
        pk__in=[str(item) for item in ids if str(item).isdigit()],
    ).select_related("task_list__space", "status")


@require_POST
def complete_tasks(request):
    for task in selected_tasks(request, payload(request)):
        change_status(task, request.user, done=True)
    complete_guidance(request.user, "task-completed")
    messages.success(request, "Tarefas concluídas")
    return back(request)


@require_POST
def move_tasks(request):
    data = payload(request)
    status_id = str(data.get("status", ""))
    status = status_id.isdigit() and (
        Status.objects.filter(
            pk=status_id, space=editable_active_space(request.user)
        ).first()
    )
    if not status:
        return back(request, {"move_status": "Escolha uma das situações."})
    for task in selected_tasks(request, data):
        change_status(task, request.user, status=status)
    messages.success(request, "Tarefas movidas")
    return back(request)


def step_title(data):
    title = str(data.get("title", "")).strip()
    if not title:
        raise ValidationError("Informe a etapa.")
    return title[:200]


@require_POST
def create_step(request, task_id):
    task = editable_task(request.user, task_id)
    try:
        title = step_title(payload(request))
    except ValidationError as error:
        return back(request, {"step_title": error.messages[0]})
    task.steps.create(title=title)
    return back(request)


def step_of(user, step_id):
    step = get_object_or_404(Step, pk=step_id, task__task_list__space__members=user)
    if not step.task.space.can_edit(user):
        raise PermissionDenied
    return step


@require_POST
def update_step(request, step_id):
    step = step_of(request.user, step_id)
    try:
        step.title = step_title(payload(request))
    except ValidationError as error:
        return back(request, {"step_title": error.messages[0]})
    step.save(update_fields=["title"])
    return back(request)


@require_POST
def toggle_step(request, step_id):
    step = step_of(request.user, step_id)
    step.done = not step.done
    step.save(update_fields=["done"])
    return back(request)


@require_POST
def delete_step(request, step_id):
    step_of(request.user, step_id).delete()
    return back(request)


@require_GET
def parameters_view(request, space_id):
    space = space_of(request.user, space_id, Membership.EDITORS)
    choose_space(request.user, space)
    return render(
        request,
        "Parameters",
        {"space": space_props(space), "onlyLists": not space.is_owner(request.user)},
    )


@require_GET
def lists_view(request, space_id):
    space = space_of(request.user, space_id, Membership.EDITORS)
    choose_space(request.user, space)
    return render(
        request,
        "Lists",
        {
            "space": space_props(space),
            "colors": color_options(),
            "lists": [
                {
                    "id": item.id,
                    "name": item.name,
                    "color": item.color,
                    "colorName": item.get_color_display(),
                    "taskCount": item.tasks.count(),
                }
                for item in space.lists.all()
            ],
        },
    )


@require_POST
def create_list(request, space_id):
    space = space_of(request.user, space_id, Membership.EDITORS)
    form = TaskListForm(payload(request), instance=TaskList(space=space))
    if not form.is_valid():
        return back(request, first_errors(form))
    form.save()
    messages.success(request, "Lista criada")
    return back(request)


def list_of(user, list_id):
    task_list = get_object_or_404(TaskList, pk=list_id, space__members=user)
    space_of(user, task_list.space_id, Membership.EDITORS)
    return task_list


@require_GET
def list_view(request, list_id):
    task_list = list_of(request.user, list_id)
    choose_space(request.user, task_list.space)
    return render(
        request,
        "List",
        {
            "space": space_props(task_list.space),
            "colors": color_options(),
            "list": {
                "id": task_list.id,
                "name": task_list.name,
                "color": task_list.color,
                "colorName": task_list.get_color_display(),
                "taskCount": task_list.tasks.count(),
                "canDelete": task_list.space.lists.count() > 1,
            },
        },
    )


@require_POST
def update_list(request, list_id):
    task_list = list_of(request.user, list_id)
    form = TaskListForm(payload(request), instance=task_list)
    if not form.is_valid():
        return back(request, first_errors(form))
    form.save()
    messages.success(request, "Lista salva")
    return back(request)


@require_POST
def delete_list(request, list_id):
    task_list = list_of(request.user, list_id)
    try:
        task_list.delete()
    except ValidationError as error:
        return back(request, {"list": error.messages[0]})
    messages.success(request, "Lista excluída")
    return redirect("lists", space_id=task_list.space_id)


@require_GET
def statuses_view(request, space_id):
    space = owned_space(request.user, space_id)
    choose_space(request.user, space)
    return render(
        request,
        "Statuses",
        {
            "space": space_props(space),
            "statuses": [
                {
                    "id": s.id,
                    "name": s.name,
                    "completes": s.completes,
                    "taskCount": s.tasks.count(),
                }
                for s in space.statuses.all()
            ],
        },
    )


def status_name(data):
    name = str(data.get("name", "")).strip()
    if not name:
        raise ValidationError("Informe um nome.")
    return name[:40]


@require_POST
def create_status(request, space_id):
    space = owned_space(request.user, space_id)
    data = payload(request)
    try:
        name = status_name(data)
    except ValidationError as error:
        return back(request, {"name": error.messages[0]})
    position = (space.statuses.aggregate(Max("position"))["position__max"] or 0) + 1
    space.statuses.create(
        name=name, position=position, completes=bool(data.get("completes"))
    )
    messages.success(request, "Situação criada")
    return back(request)


def owned_status(user, status_id):
    status = get_object_or_404(Status, pk=status_id, space__members=user)
    owned_space(user, status.space_id)
    return status


@require_GET
def status_view(request, status_id):
    status = owned_status(request.user, status_id)
    choose_space(request.user, status.space)
    previous = status.previous()
    return render(
        request,
        "Status",
        {
            "space": space_props(status.space),
            "status": {
                "id": status.id,
                "name": status.name,
                "completes": status.completes,
                "taskCount": status.tasks.count(),
                "canDelete": status.can_be_deleted(),
                "afterId": str(previous.id) if previous else "",
                "afterName": previous.name if previous else None,
            },
            "others": [
                option
                for option in status_options(status.space)
                if option["value"] != str(status.id)
            ],
        },
    )


@require_POST
def update_status(request, status_id):
    status = owned_status(request.user, status_id)
    data = payload(request)
    try:
        name = status_name(data)
    except ValidationError as error:
        return back(request, {"name": error.messages[0]})
    after = str(data.get("after", ""))
    previous = None
    if after:
        others = status.space.statuses.exclude(pk=status.pk)
        previous = after.isdigit() and others.filter(pk=after).first()
        if not previous:
            return back(request, {"after": "Escolha uma das situações."})
    completes = bool(data.get("completes"))
    if not status.keeps_both_kinds(completes=completes):
        return back(
            request,
            {
                "status": "O espaço precisa de uma situação que conclui e uma que não conclui."
            },
        )
    with transaction.atomic():
        if completes != status.completes:
            status.tasks.update(completed_at=timezone.now() if completes else None)
        status.name, status.completes = name, completes
        status.save()
        status.place_after(previous)
    messages.success(request, "Situação salva")
    return back(request)


@require_POST
def move_status(request, status_id):
    status = owned_status(request.user, status_id)
    after = str(payload(request).get("after") or "")
    previous = None
    if after:
        others = status.space.statuses.exclude(pk=status.pk)
        previous = after.isdigit() and others.filter(pk=after).first()
        if not previous:
            return back(request, {"board": "A coluna não foi movida."})
    status.place_after(previous)
    return back(request)


@require_POST
def delete_status(request, status_id):
    status = owned_status(request.user, status_id)
    try:
        status.delete()
    except ValidationError as error:
        return back(request, {"status": error.messages[0]})
    messages.success(request, "Situação excluída")
    return redirect("statuses", space_id=status.space_id)


@require_GET
def fields_view(request, space_id):
    space = owned_space(request.user, space_id)
    choose_space(request.user, space)
    return render(
        request,
        "Fields",
        {
            "space": space_props(space),
            "fields": {
                "location": space.location_enabled,
                "duration": space.duration_enabled,
                "tags": space.tags_enabled,
            },
        },
    )


@require_POST
def update_fields(request, space_id):
    space = owned_space(request.user, space_id)
    data = payload(request)
    space.location_enabled = bool(data.get("location"))
    space.duration_enabled = bool(data.get("duration"))
    space.tags_enabled = bool(data.get("tags"))
    space.save()
    messages.success(request, "Campos salvos")
    return back(request)


def preferences_of(user):
    return Preferences.objects.get_or_create(user=user)[0]


def complete_guidance(user, completion):
    preferences = preferences_of(user)
    if completion not in preferences.completions:
        preferences.completions = [*preferences.completions, completion]
        preferences.save(update_fields=["completions"])


@require_GET
def appearance_view(request):
    return render(request, "Appearance")


APPEARANCE_CHOICES = {
    "theme": {"system", "light", "dark"},
    "text_size": {"87.5", "100", "112.5", "125", "140"},
    "color_vision": {"default", "protan-deutan", "tritan"},
    "guidance_mode": {"adaptive", "guided", "compact"},
}

MAX_SHORTCUTS = 3


def valid_shortcuts(value):
    return (
        isinstance(value, list)
        and len(value) <= MAX_SHORTCUTS
        and all(
            isinstance(href, str)
            and href.startswith("/")
            and not href.startswith("//")
            and len(href) <= 200
            for href in value
        )
    )


@require_POST
def update_preferences(request):
    preferences = preferences_of(request.user)
    data = payload(request)
    for field, choices in APPEARANCE_CHOICES.items():
        if data.get(field) in choices:
            setattr(preferences, field, data[field])
    if "menu_collapsed" in data:
        preferences.menu_collapsed = bool(data["menu_collapsed"])
    if valid_shortcuts(data.get("shortcuts")):
        preferences.shortcuts = data["shortcuts"]
    if data.get("reset_guidance"):
        preferences.completions = []
        messages.success(request, "Explicações reabertas")
    preferences.save()
    return back(request)


def space_name(data):
    name = str(data.get("name", "")).strip()
    if not name:
        raise ValidationError("Informe um nome.")
    return name[:80]


def choose_space(user, space):
    preferences = preferences_of(user)
    preferences.active_space = space
    preferences.save(update_fields=["active_space"])


@require_POST
def switch_space(request):
    space_id = str(payload(request).get("space", ""))
    if not space_id.isdigit():
        raise BadRequest
    choose_space(request.user, space_of(request.user, space_id))
    return redirect("home")


@require_POST
def create_space(request):
    try:
        name = space_name(payload(request))
    except ValidationError as error:
        return back(request, {"space_name": error.messages[0]})
    choose_space(request.user, Space.create_for(request.user, name, personal=False))
    messages.success(request, "Espaço criado")
    return redirect("home")


@require_POST
def rename_space(request, space_id):
    space = space_of(request.user, space_id, OWNER, team=True)
    try:
        space.name = space_name(payload(request))
    except ValidationError as error:
        return back(request, {"space_name": error.messages[0]})
    space.save(update_fields=["name"])
    messages.success(request, "Espaço renomeado")
    return back(request)


@require_POST
def delete_space(request, space_id):
    space_of(request.user, space_id, OWNER, team=True).delete()
    messages.success(request, "Espaço excluído")
    return redirect("home")


def pending_invitations(space):
    return space.invitations.filter(
        canceled_at=None, used_by=None, expires_at__gt=timezone.now()
    )


@require_GET
def team_view(request, space_id):
    space = space_of(request.user, space_id, team=True)
    choose_space(request.user, space)
    props = {
        "space": space_props(space),
        "isOwner": space.is_owner(request.user),
        "newInvitationLink": request.session.pop("new_invitation_link", None),
        "members": [
            {
                "id": membership.id,
                "name": membership.user.get_username(),
                "role": membership.get_role_display(),
            }
            for membership in space.memberships.select_related("user")
        ],
    }
    if props["isOwner"]:
        props |= {
            "roles": role_options(),
            "listCount": space.lists.count(),
            "taskCount": Task.objects.filter(task_list__space=space).count(),
            "invitations": [
                {
                    "id": invitation.id,
                    "role": invitation.get_role_display(),
                    "expires": shown_moment(invitation.expires_at),
                }
                for invitation in pending_invitations(space)
            ],
            "events": history_entries(
                space.events.select_related("author", "subject")
            ),
        }
    return render(request, "Team", props)


def role_options():
    return [
        {"value": value, "label": label} for value, label in Membership.Role.choices
    ]


def chosen_role(data):
    role = data.get("role")
    if role not in Membership.Role.values:
        raise ValidationError("Escolha um dos papéis.")
    return role


@require_POST
def create_invitation(request, space_id):
    space = space_of(request.user, space_id, OWNER, team=True)
    try:
        invitation = space.invite(request.user, chosen_role(payload(request)))
    except ValidationError as error:
        return back(request, {"role": error.messages[0]})
    request.session["new_invitation_link"] = request.build_absolute_uri(
        f"/convites/{invitation.token}"
    )
    return back(request)


@require_POST
def cancel_invitations(request, space_id):
    space = space_of(request.user, space_id, OWNER, team=True)
    ids = payload(request).get("ids")
    if not isinstance(ids, list):
        raise BadRequest
    for invitation in pending_invitations(space).filter(
        pk__in=[str(item) for item in ids if str(item).isdigit()]
    ):
        invitation.cancel(request.user)
    messages.success(request, "Convites cancelados")
    return back(request)


@require_GET
def invitation_view(request, token):
    invitation = get_object_or_404(Invitation, token=token)
    return render(
        request,
        "Invitation",
        {
            "token": token,
            "spaceName": invitation.space.name,
            "invitedBy": invitation.created_by.get_username(),
            "role": invitation.get_role_display(),
            "problem": invitation.problem_for(request.user),
        },
    )


@require_POST
def accept_invitation(request, token):
    invitation = get_object_or_404(Invitation, token=token)
    try:
        invitation.accept(request.user)
    except ValidationError as error:
        return back(request, {"invitation": error.messages[0]})
    choose_space(request.user, invitation.space)
    messages.success(request, "Convite aceito")
    return redirect("home")


def membership_of(user, membership_id):
    membership = get_object_or_404(
        Membership.objects.select_related("space", "user"),
        pk=membership_id,
        space__members=user,
    )
    space_of(user, membership.space_id, OWNER, team=True)
    return membership


@require_GET
def member_view(request, space_id, membership_id):
    membership = membership_of(request.user, membership_id)
    if membership.space_id != space_id:
        raise Http404
    choose_space(request.user, membership.space)
    return render(
        request,
        "Member",
        {
            "space": space_props(membership.space),
            "roles": role_options(),
            "member": {
                "id": membership.id,
                "name": membership.user.get_username(),
                "role": membership.role,
                "roleName": membership.get_role_display(),
                "isLastOwner": membership.is_last_owner(),
                "isMe": membership.user == request.user,
            },
        },
    )


@require_POST
def change_role(request, membership_id):
    membership = membership_of(request.user, membership_id)
    try:
        membership.change_role(chosen_role(payload(request)), request.user)
    except ValidationError as error:
        return back(request, {"role": error.messages[0]})
    messages.success(request, "Papel salvo")
    return back(request)


@require_POST
def remove_member(request, membership_id):
    membership = membership_of(request.user, membership_id)
    try:
        membership.leave(request.user)
    except ValidationError as error:
        return back(request, {"member": error.messages[0]})
    messages.success(request, "Pessoa removida")
    if membership.user == request.user:
        return redirect("home")
    return redirect("team", space_id=membership.space_id)


@require_POST
def leave_space(request, space_id):
    space = space_of(request.user, space_id, team=True)
    try:
        space.memberships.get(user=request.user).leave(request.user)
    except ValidationError as error:
        return back(request, {"member": error.messages[0]})
    messages.success(request, "Você saiu")
    return redirect("home")


@require_POST
def create_comment(request, task_id):
    task = editable_task(request.user, task_id)
    if task.space.personal:
        raise Http404
    text = str(payload(request).get("text", "")).strip()
    if not text:
        return back(request, {"comment": "Escreva o comentário."})
    if len(text) > COMMENT_LIMIT:
        return back(request, {"comment": f"Use até {COMMENT_LIMIT} caracteres."})
    task.comments.create(author=request.user, text=text)
    messages.success(request, "Comentário enviado")
    return back(request)


@require_POST
def delete_comment(request, comment_id):
    comment = get_object_or_404(
        Comment.objects.select_related("task__task_list__space"),
        pk=comment_id,
        task__task_list__space__members=request.user,
    )
    if comment.author != request.user and not comment.task.space.is_owner(
        request.user
    ):
        raise PermissionDenied
    comment.delete()
    messages.success(request, "Comentário excluído")
    return back(request)
