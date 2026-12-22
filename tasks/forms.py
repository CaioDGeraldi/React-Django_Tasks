import re
import unicodedata
from datetime import date, time, timedelta

from django import forms
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm
from django.core.exceptions import ValidationError

from .models import Status, Task, TaskList

TITLE_REQUIRED = {"required": "Informe um título."}

WEEKDAYS = ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"]
ENTRY_PRIORITIES = {
    "!alta": Task.Priority.HIGH,
    "!media": Task.Priority.MEDIUM,
    "!baixa": Task.Priority.LOW,
}
ENTRY_DATE = re.compile(r"(\d{1,2})/(\d{1,2})(?:/(\d{4}))?")
ENTRY_TIME = re.compile(r"([01]?\d|2[0-3])(?:h|:([0-5]\d))")
ONLY_ONE = {
    "dates": "Deixe só uma data.",
    "times": "Deixe só um horário.",
    "priorities": "Deixe só uma prioridade.",
    "lists": "Deixe só uma lista.",
}


def without_accents(text):
    return "".join(
        c
        for c in unicodedata.normalize("NFD", text.casefold())
        if unicodedata.category(c) != "Mn"
    )


def list_key(name):
    return re.sub(r"[\s-]", "", without_accents(name))


def sorted_by_name(task_lists):
    return sorted(task_lists, key=lambda item: (without_accents(item.name), item.id))


def entry_date(word, today):
    if word == "hoje":
        return today
    if word == "amanha":
        return today + timedelta(days=1)
    weekday = word.removesuffix("-feira")
    if weekday in WEEKDAYS:
        ahead = (WEEKDAYS.index(weekday) - today.weekday() - 1) % 7 + 1
        return today + timedelta(days=ahead)
    match = ENTRY_DATE.fullmatch(word)
    if not match:
        return False
    day, month, year = (int(part) if part else None for part in match.groups())
    if year is None:
        year = today.year + ((month, day) < (today.month, today.day))
    try:
        return date(year, month, day)
    except ValueError:
        return None


def read_entry(text, space, today, last_list=None):
    found = {"dates": [], "times": [], "priorities": [], "lists": [], "people": []}
    words = []
    for word in text.split():
        key = without_accents(word)
        if (day := entry_date(key, today)) is not False:
            found["dates"].append((word, day))
        elif match := ENTRY_TIME.fullmatch(key):
            found["times"].append(time(int(match[1]), int(match[2] or 0)))
        elif key in ENTRY_PRIORITIES:
            found["priorities"].append(ENTRY_PRIORITIES[key])
        elif key.startswith("#") and len(key) > 1:
            found["lists"].append(word[1:])
        elif key.startswith("@") and len(key) > 1 and not space.personal:
            found["people"].append(word[1:])
        else:
            words.append(word)
    title = " ".join(words)
    if not title:
        raise ValidationError("Escreva o que é a tarefa.")
    for kind, message in ONLY_ONE.items():
        if len(found[kind]) > 1:
            raise ValidationError(message)
    if found["lists"]:
        name = found["lists"][0]
        matching = [
            item for item in space.lists.all() if list_key(item.name) == list_key(name)
        ]
        if not matching:
            raise ValidationError(f"Não há lista {name} neste espaço.")
        if len(matching) > 1:
            raise ValidationError(
                f"Há duas listas {name}. Renomeie uma em Parâmetros."
            )
        task_list = matching[0]
    else:
        task_list = last_list or sorted_by_name(space.lists.all())[0]
    editors = {without_accents(user.get_username()): user for user in space.editors()}
    for name in found["people"]:
        if without_accents(name) not in editors:
            raise ValidationError(f"{name} não pode ser responsável neste espaço.")
    for word, day in found["dates"]:
        if day is None:
            raise ValidationError(f"Confira a data {word}.")
    due_time = found["times"][0] if found["times"] else None
    due_date = found["dates"][0][1] if found["dates"] else due_time and today
    return {
        "title": title,
        "task_list": task_list,
        "due_date": due_date,
        "due_time": due_time,
        "priority": found["priorities"][0]
        if found["priorities"]
        else Task.Priority.NONE,
        "assignees": {editors[without_accents(name)] for name in found["people"]},
    }


class LoginForm(AuthenticationForm):
    error_messages = {
        "invalid_login": "Usuário ou senha não conferem. Confira e tente de novo.",
        "inactive": "Esta conta está desativada.",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["username"].error_messages["required"] = "Informe o usuário."
        self.fields["password"].error_messages["required"] = "Informe a senha."


class RegisterForm(UserCreationForm):
    password2 = None

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["username"].error_messages.update(
            required="Informe um usuário.",
            unique="Este usuário já existe. Escolha outro.",
        )
        self.fields["password1"].error_messages["required"] = "Informe uma senha."

    def validate_password_for_user(self, user, password_field_name="password1"):
        super().validate_password_for_user(user, password_field_name)


class TaskListForm(forms.ModelForm):
    class Meta:
        model = TaskList
        fields = ["name", "color"]
        error_messages = {
            "name": {"required": "Informe um nome."},
            "color": {"invalid_choice": "Escolha uma das cores."},
        }


DATE_INVALID = {"invalid": "Use uma data como 31/12/2026."}
PRIORITY_INVALID = {"invalid_choice": "Escolha uma das prioridades."}
LIST_INVALID = {"invalid_choice": "Escolha uma das listas."}


class TaskCreateForm(forms.ModelForm):
    class Meta:
        model = Task
        fields = ["title", "task_list", "due_date", "priority"]
        error_messages = {
            "title": TITLE_REQUIRED,
            "task_list": LIST_INVALID,
            "due_date": DATE_INVALID,
            "priority": PRIORITY_INVALID,
        }

    def __init__(self, *args, space, **kwargs):
        super().__init__(*args, **kwargs)
        self.space = space
        self.fields["task_list"].queryset = space.lists.all()
        self.fields["task_list"].required = False
        self.fields["priority"].required = False

    def clean_task_list(self):
        return self.cleaned_data["task_list"] or self.space.first_list()

    def clean_priority(self):
        return self.cleaned_data["priority"] or Task.Priority.NONE


class DurationField(forms.Field):
    def to_python(self, value):
        if value in (None, ""):
            return None
        if isinstance(value, int):
            return value
        if not isinstance(value, dict):
            raise forms.ValidationError("Informe horas e minutos.")
        hours, minutes = value.get("hours") or 0, value.get("minutes") or 0
        try:
            hours, minutes = int(hours), int(minutes)
        except (TypeError, ValueError):
            raise forms.ValidationError("Use só números em horas e minutos.")
        if hours < 0 or not 0 <= minutes < 60:
            raise forms.ValidationError("Use de 0 a 59 minutos.")
        return hours * 60 + minutes or None


class TagsField(forms.Field):
    def to_python(self, value):
        words = (
            re.split(r"[,\n]", value or "") if isinstance(value, str) else value or []
        )
        return list(
            dict.fromkeys(str(word).strip() for word in words if str(word).strip())
        )


class TaskForm(forms.ModelForm):
    duration_minutes = DurationField(required=False)
    tags = TagsField(required=False)

    optional_fields = {
        "location": "location_enabled",
        "duration_minutes": "duration_enabled",
        "tags": "tags_enabled",
    }

    class Meta:
        model = Task
        fields = [
            "title",
            "task_list",
            "status",
            "priority",
            "due_date",
            "due_time",
            "start_date",
            "notes",
            "location",
            "duration_minutes",
            "tags",
        ]
        error_messages = {
            "title": TITLE_REQUIRED,
            "task_list": LIST_INVALID,
            "due_date": DATE_INVALID,
            "start_date": DATE_INVALID,
            "due_time": {"invalid": "Use um horário como 14:30."},
            "status": {"invalid_choice": "Escolha uma das situações."},
            "priority": PRIORITY_INVALID,
        }

    def __init__(self, *args, space, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["task_list"].queryset = space.lists.all()
        self.fields["status"].queryset = Status.objects.filter(space=space)
        for field, setting in self.optional_fields.items():
            if not getattr(space, setting):
                del self.fields[field]
