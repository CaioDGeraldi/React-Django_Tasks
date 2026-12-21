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
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.http import require_GET, require_POST
from inertia import render

from .forms import LoginForm, RegisterForm, TaskForm, TaskListForm, TaskTitleForm
from .models import Preferences, Space, Status, Step, Task, TaskList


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


def tasks_of(user):
    return Task.objects.filter(task_list__space__members=user).select_related(
        "status", "task_list__space"
    )


def owned_space(user, space_id):
    space = get_object_or_404(Space, pk=space_id, members=user)
    if not space.is_owner(user):
        raise PermissionDenied
    return space


def task_summary(task, today):
    return {
        "id": task.id,
        "title": task.title,
        "done": task.done,
        "listId": task.task_list_id,
        "listName": task.task_list.name,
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
        "statusId": task.status_id,
        "priority": task.priority,
        "dueDate": task.due_date and task.due_date.isoformat(),
        "dueTime": task.due_time and task.due_time.strftime("%H:%M"),
        "startDate": task.start_date and task.start_date.isoformat(),
        "notes": task.notes,
        "statuses": [{"id": s.id, "name": s.name} for s in space.statuses.all()],
        "steps": [
            {"id": s.id, "title": s.title, "done": s.done} for s in task.steps.all()
        ],
    }
    if space.location_enabled:
        detail["location"] = task.location
    if space.duration_enabled:
        minutes = task.duration_minutes or 0
        detail["duration"] = {
            "hours": minutes // 60 if minutes else "",
            "minutes": minutes % 60 if minutes else "",
        }
    if space.tags_enabled:
        detail["tags"] = ", ".join(task.tags)
    return detail


def open_task(request):
    task_id = request.GET.get("tarefa", "")
    if not task_id.isdigit():
        return None
    return task_detail(get_object_or_404(tasks_of(request.user), pk=task_id))


def tasks_page(request, title, tasks, kind, extra=None):
    today = timezone.localdate()
    tasks = list(tasks)
    return render(
        request,
        "Tasks",
        {
            "title": title,
            "kind": kind,
            "pending": [task_summary(t, today) for t in tasks if not t.done],
            "completed": [task_summary(t, today) for t in tasks if t.done],
            "task": open_task(request),
            **(extra or {}),
        },
    )


def pending_of(user):
    return tasks_of(user).filter(status__completes=False)


@login_not_required
def login_view(request):
    if request.method == "POST":
        form = LoginForm(request, data=payload(request))
        if form.is_valid():
            login(request, form.get_user())
            return redirect("today")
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
            return redirect("today")
        return back(request, first_errors(form))
    return render(request, "Register")


@require_POST
def logout_view(request):
    logout(request)
    return redirect("login")


@require_GET
def home(request):
    return redirect("today")


@require_GET
def today_view(request):
    today = timezone.localdate()
    tasks = (
        pending_of(request.user)
        .filter(due_date__lte=today)
        .order_by("due_date", "due_time", "id")
    )
    return tasks_page(request, "Hoje", tasks, "today")


@require_GET
def important_view(request):
    return tasks_page(
        request,
        "Importante",
        pending_of(request.user).filter(priority=Task.Priority.HIGH),
        "important",
    )


@require_GET
def planned_view(request):
    tasks = (
        pending_of(request.user)
        .exclude(due_date=None)
        .order_by("due_date", "due_time", "id")
    )
    return tasks_page(request, "Planejado", tasks, "planned")


def matches(task, query):
    texts = [task.title] + (task.tags if task.space.tags_enabled else [])
    return any(query in without_accents(text) for text in texts)


@require_GET
def all_view(request):
    query = request.GET.get("busca", "").strip()
    tasks = tasks_of(request.user)
    if query:
        tasks = [task for task in tasks if matches(task, without_accents(query))]
    return tasks_page(request, "Todas", tasks, "all", {"query": query})


@require_GET
def list_view(request, list_id):
    task_list = get_object_or_404(TaskList, pk=list_id, space__members=request.user)
    tasks = task_list.tasks.select_related("status", "task_list__space")
    return tasks_page(
        request,
        task_list.name,
        tasks,
        "list",
        {
            "list": {
                "id": task_list.id,
                "name": task_list.name,
                "color": task_list.color,
                "taskCount": task_list.tasks.count(),
            },
            "colors": [
                {"value": value, "label": label}
                for value, label in TaskList.Color.choices
            ],
        },
    )


def calendar_events(user, month_start):
    month_end = month_start.replace(
        day=calendar.monthrange(month_start.year, month_start.month)[1]
    )
    tasks = pending_of(user).exclude(due_date=None, start_date=None)
    events = []
    for task in tasks:
        first = task.start_date or task.due_date
        last = task.due_date or task.start_date
        if first <= month_end and last >= month_start:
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


@require_GET
def calendar_view(request):
    today = timezone.localdate()
    try:
        month_start = date.fromisoformat(request.GET.get("mes", "") + "-01")
    except ValueError:
        month_start = today.replace(day=1)
    return render(
        request,
        "Calendar",
        {
            "month": month_start.strftime("%Y-%m"),
            "events": calendar_events(request.user, month_start),
            "task": open_task(request),
        },
    )


@require_GET
def lists_view(request, space_id):
    space = get_object_or_404(Space, pk=space_id, members=request.user)
    return render(
        request,
        "Lists",
        {
            "space": {"id": space.id, "name": space.name},
            "lists": [
                {
                    "id": task_list.id,
                    "name": task_list.name,
                    "taskCount": task_list.tasks.count(),
                }
                for task_list in space.lists.all()
            ],
        },
    )


@require_POST
def create_list(request, space_id):
    space = get_object_or_404(Space, pk=space_id, members=request.user)
    form = TaskListForm(payload(request), instance=TaskList(space=space))
    if not form.is_valid():
        return back(request, first_errors(form))
    task_list = form.save()
    complete_guidance(request.user, "list-created")
    messages.success(request, "Lista criada")
    return redirect("list", list_id=task_list.id)


@require_POST
def update_list(request, list_id):
    task_list = get_object_or_404(TaskList, pk=list_id, space__members=request.user)
    form = TaskListForm(payload(request), instance=task_list)
    if not form.is_valid():
        return back(request, first_errors(form))
    form.save()
    messages.success(request, "Lista salva")
    return back(request)


@require_POST
def delete_list(request, list_id):
    task_list = get_object_or_404(TaskList, pk=list_id, space__members=request.user)
    space_id = task_list.space_id
    task_list.delete()
    messages.success(request, "Lista excluída")
    return redirect("lists", space_id=space_id)


@require_POST
def create_task(request, list_id):
    task_list = get_object_or_404(TaskList, pk=list_id, space__members=request.user)
    form = TaskTitleForm(
        payload(request),
        instance=Task(
            task_list=task_list, status=task_list.space.first_status(completes=False)
        ),
    )
    if not form.is_valid():
        return back(request, first_errors(form))
    form.save()
    complete_guidance(request.user, "task-added")
    return back(request)


@require_POST
def update_task(request, task_id):
    task = get_object_or_404(tasks_of(request.user), pk=task_id)
    form = TaskForm(payload(request), instance=task, space=task.space)
    if not form.is_valid():
        return back(request, first_errors(form))
    form.save()
    messages.success(request, "Tarefa salva")
    return back(request)


@require_POST
def toggle_task(request, task_id):
    task = get_object_or_404(tasks_of(request.user), pk=task_id)
    task.set_done(not task.done)
    if task.done:
        complete_guidance(request.user, "task-completed")
    return back(request)


@require_POST
def delete_task(request, task_id):
    get_object_or_404(tasks_of(request.user), pk=task_id).delete()
    messages.success(request, "Tarefa excluída")
    target = request.headers.get("Referer", "/").split("?")[0]
    return redirect(
        target
        if url_has_allowed_host_and_scheme(target, allowed_hosts={request.get_host()})
        else "/"
    )


@require_POST
def create_step(request, task_id):
    task = get_object_or_404(tasks_of(request.user), pk=task_id)
    title = str(payload(request).get("title", "")).strip()
    if not title:
        return back(request, {"step": "Informe a etapa."})
    task.steps.create(title=title[:200])
    return back(request)


def step_of(user, step_id):
    return get_object_or_404(Step, pk=step_id, task__task_list__space__members=user)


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
    return render(
        request, "Parameters", {"space": {"id": space.id, "name": space.name}}
    )


def status_rows(space):
    return [
        {
            "id": s.id,
            "name": s.name,
            "completes": s.completes,
            "taskCount": s.tasks.count(),
        }
        for s in space.statuses.all()
    ]


@require_GET
def statuses_view(request, space_id):
    space = owned_space(request.user, space_id)
    return render(
        request,
        "Statuses",
        {"space": {"id": space.id, "name": space.name}, "statuses": status_rows(space)},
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


@require_POST
def update_status(request, status_id):
    status = owned_status(request.user, status_id)
    data = payload(request)
    try:
        name = status_name(data)
    except ValidationError as error:
        return back(request, {"name": error.messages[0]})
    completes = bool(data.get("completes"))
    if not status.keeps_both_kinds(completes=completes):
        return back(
            request,
            {
                "status": "O espaço precisa de uma situação que conclui e uma que não conclui."
            },
        )
    status.name, status.completes = name, completes
    status.save()
    messages.success(request, "Situação salva")
    return back(request)


@require_POST
def move_status(request, status_id):
    status = owned_status(request.user, status_id)
    ordered = list(status.space.statuses.all())
    index = ordered.index(status)
    other = index + (1 if payload(request).get("direction") == "down" else -1)
    if 0 <= other < len(ordered):
        ordered[index], ordered[other] = ordered[other], ordered[index]
        for position, item in enumerate(ordered, start=1):
            Status.objects.filter(pk=item.pk).update(position=position)
    return back(request)


@require_POST
def delete_status(request, status_id):
    status = owned_status(request.user, status_id)
    try:
        status.delete()
    except ValidationError as error:
        return back(request, {"status": error.messages[0]})
    messages.success(request, "Situação excluída")
    return back(request)


@require_GET
def fields_view(request, space_id):
    space = owned_space(request.user, space_id)
    return render(
        request,
        "Fields",
        {
            "space": {"id": space.id, "name": space.name},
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


@require_POST
def update_preferences(request):
    preferences = preferences_of(request.user)
    data = payload(request)
    for field, choices in APPEARANCE_CHOICES.items():
        if data.get(field) in choices:
            setattr(preferences, field, data[field])
    if "menu_collapsed" in data:
        preferences.menu_collapsed = bool(data["menu_collapsed"])
    if data.get("reset_guidance"):
        preferences.completions = []
        messages.success(request, "Explicações reabertas")
    preferences.save()
    return back(request)
