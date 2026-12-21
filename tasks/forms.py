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
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["username"].error_messages.update(
            required="Informe um usuário.",
            unique="Este usuário já existe. Escolha outro.",
        )
        self.fields["password1"].error_messages["required"] = "Informe uma senha."
        self.fields["password2"].error_messages["required"] = "Repita a senha."
        self.error_messages = {
            **self.error_messages,
            "password_mismatch": "As senhas não são iguais.",
        }


class TaskListForm(forms.ModelForm):
    class Meta:
        model = TaskList
        fields = ["name", "color"]
        error_messages = {
            "name": {"required": "Informe um nome."},
            "color": {"invalid_choice": "Escolha uma das cores."},
        }


class TaskTitleForm(forms.ModelForm):
    class Meta:
        model = Task
        fields = ["title"]
        error_messages = {"title": TITLE_REQUIRED}


class DurationField(forms.Field):
    def to_python(self, value):
        if value in (None, ""):
            return None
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
            "due_date": {"invalid": "Use uma data como 31/12/2026."},
            "start_date": {"invalid": "Use uma data como 31/12/2026."},
            "due_time": {"invalid": "Use um horário como 14:30."},
            "status": {"invalid_choice": "Escolha uma das situações."},
            "priority": {"invalid_choice": "Escolha uma das prioridades."},
        }

    def __init__(self, *args, space, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["status"].queryset = Status.objects.filter(space=space)
        for field, setting in self.optional_fields.items():
            if not getattr(space, setting):
                del self.fields[field]
