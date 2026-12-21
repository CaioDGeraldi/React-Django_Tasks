import re

from django import forms
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm

from .models import Status, Task, TaskList

TITLE_REQUIRED = {"required": "Informe um título."}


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
