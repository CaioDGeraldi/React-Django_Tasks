import calendar
import json
import unicodedata
from datetime import date, time

from django.contrib import messages
from django.contrib.auth import login, logout
from django.contrib.auth.decorators import login_not_required
from django.core.exceptions import BadRequest, PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import Max
from django.forms import model_to_dict
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.http import require_GET, require_POST
from inertia import render

from .forms import LoginForm, RegisterForm, TaskCreateForm, TaskForm, TaskListForm
from .models import Preferences, Space, Status, Step, Task, TaskList

HOME_GROUP_SIZE = 5

PRIORITY_FILTERS = {
    "alta": Task.Priority.HIGH,
    "media": Task.Priority.MEDIUM,
    "baixa": Task.Priority.LOW,
    "nenhuma": Task.Priority.NONE,
}

FILTER_KEYS = ["busca", "lista", "situacao", "prioridade", "vencimento"]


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


def back(request, errors=None):
    if errors:
        request.session["errors"] = errors
    target = request.headers.get("Referer", "")
    if not url_has_allowed_host_and_scheme(target, allowed_hosts={request.get_host()}):
        target = "/"
    return redirect(target)


def without_accents(text):
    return "".join(
        c
        for c in unicodedata.normalize("NFD", text.casefold())
        if unicodedata.category(c) != "Mn"
    )


def active_space(user):
    return user.spaces.order_by("id").first()


def tasks_of(user):
    return Task.objects.filter(task_list__space__members=user).select_related(
        "status", "task_list__space"
    )


def owned_space(user, space_id):
    space = get_object_or_404(Space, pk=space_id, members=user)
    if not space.is_owner(user):
        raise PermissionDenied
    return space


def space_props(space):
    return {"id": space.id, "name": space.name}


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
    tasks = Task.objects.filter(task_list__space=space).select_related(
        "status", "task_list__space"
    )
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


@login_not_required
def login_view(request):
    if request.method == "POST":
        form = LoginForm(request, data=payload(request))
        if form.is_valid():
            login(request, form.get_user())
            return redirect("home")
        return back(request, first_errors(form))
    return render(request, "Login")


@login_not_required
def register_view(request):
    if request.method == "POST":
        form = RegisterForm(payload(request))
        if form.is_valid():
            with transaction.atomic():
                user = form.save()
                Space.create_personal(user)
            login(request, user)
            return redirect("home")
        return back(request, first_errors(form))
    return render(request, "Register")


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
    pending = Task.objects.filter(
        task_list__space=active_space(request.user), status__completes=False
    ).select_related("status", "task_list")

    def group(tasks):
        return [task_row(task, today) for task in tasks[:HOME_GROUP_SIZE]]

    return render(
        request,
        "Home",
        {
            "overdue": group(pending.filter(due_date__lt=today)),
            "dueToday": group(pending.filter(due_date=today)),
            "important": group(pending.filter(priority=Task.Priority.HIGH)),
        },
    )


@require_GET
def tasks_view(request):
    space = active_space(request.user)
    today = timezone.localdate()
    filters = {key: request.GET.get(key, "").strip() for key in FILTER_KEYS}
    tasks = filtered_tasks(space, filters, today)
    props = {
        "filters": filters,
        "lists": list_options(space),
        "statuses": status_options(space),
        "hasTasks": Task.objects.filter(task_list__space=space).exists(),
    }
    if request.GET.get("visao") == "calendario":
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
    space = active_space(request.user)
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
def task_view(request, task_id):
    task = get_object_or_404(tasks_of(request.user), pk=task_id)
    return render(
        request,
        "Task",
        {
            "task": task_detail(task),
            "lists": list_options(task.space),
            "statuses": status_options(task.space),
        },
    )


@require_POST
def update_task(request, task_id):
    task = get_object_or_404(tasks_of(request.user), pk=task_id)
    data = {**model_to_dict(task, fields=TaskForm.Meta.fields), **payload(request)}
    form = TaskForm(data, instance=task, space=task.space)
    if not form.is_valid():
        return back(request, first_errors(form))
    form.save()
    messages.success(request, "Tarefa salva")
    return back(request)


@require_POST
def complete_task(request, task_id, done):
    task = get_object_or_404(tasks_of(request.user), pk=task_id)
    task.set_done(done)
    if done:
        complete_guidance(request.user, "task-completed")
    messages.success(request, "Tarefa concluída" if done else "Tarefa reaberta")
    return back(request)


@require_POST
def delete_task(request, task_id):
    get_object_or_404(tasks_of(request.user), pk=task_id).delete()
    messages.success(request, "Tarefa excluída")
    return redirect("tasks")


def selected_tasks(request, data):
    ids = data.get("ids")
    if not isinstance(ids, list):
        raise BadRequest
    return Task.objects.filter(
        task_list__space=active_space(request.user),
        pk__in=[str(item) for item in ids if str(item).isdigit()],
    ).select_related("task_list__space")


@require_POST
def complete_tasks(request):
    for task in selected_tasks(request, payload(request)):
        task.set_done(True)
    complete_guidance(request.user, "task-completed")
    messages.success(request, "Tarefas concluídas")
    return back(request)


@require_POST
def move_tasks(request):
    data = payload(request)
    status_id = str(data.get("status", ""))
    status = status_id.isdigit() and (
        Status.objects.filter(pk=status_id, space=active_space(request.user)).first()
    )
    if not status:
        return back(request, {"move_status": "Escolha uma das situações."})
    selected_tasks(request, data).update(status=status)
    messages.success(request, "Tarefas movidas")
    return back(request)


def step_title(data):
    title = str(data.get("title", "")).strip()
    if not title:
        raise ValidationError("Informe a etapa.")
    return title[:200]


@require_POST
def create_step(request, task_id):
    task = get_object_or_404(tasks_of(request.user), pk=task_id)
    try:
        title = step_title(payload(request))
    except ValidationError as error:
        return back(request, {"step_title": error.messages[0]})
    task.steps.create(title=title)
    return back(request)


def step_of(user, step_id):
    return get_object_or_404(Step, pk=step_id, task__task_list__space__members=user)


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
    space = owned_space(request.user, space_id)
    return render(request, "Parameters", {"space": space_props(space)})


@require_GET
def lists_view(request, space_id):
    space = owned_space(request.user, space_id)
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
    space = owned_space(request.user, space_id)
    form = TaskListForm(payload(request), instance=TaskList(space=space))
    if not form.is_valid():
        return back(request, first_errors(form))
    form.save()
    messages.success(request, "Lista criada")
    return back(request)


def owned_list(user, list_id):
    task_list = get_object_or_404(TaskList, pk=list_id, space__members=user)
    owned_space(user, task_list.space_id)
    return task_list


@require_GET
def list_view(request, list_id):
    task_list = owned_list(request.user, list_id)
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
    task_list = owned_list(request.user, list_id)
    form = TaskListForm(payload(request), instance=task_list)
    if not form.is_valid():
        return back(request, first_errors(form))
    form.save()
    messages.success(request, "Lista salva")
    return back(request)


@require_POST
def delete_list(request, list_id):
    task_list = owned_list(request.user, list_id)
    try:
        task_list.delete()
    except ValidationError as error:
        return back(request, {"list": error.messages[0]})
    messages.success(request, "Lista excluída")
    return redirect("lists", space_id=task_list.space_id)


@require_GET
def statuses_view(request, space_id):
    space = owned_space(request.user, space_id)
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
        status.name, status.completes = name, completes
        status.save()
        status.place_after(previous)
    messages.success(request, "Situação salva")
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
