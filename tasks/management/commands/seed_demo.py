import calendar
import secrets
from datetime import time

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from tasks.models import Preferences, Space, Task

SAMPLE_LISTS = {
    ("Casa", "green"): [
        (
            "Trocar o filtro de água",
            {"due": -2, "priority": "high", "tags": ["casa", "água"]},
        ),
        ("Pagar a conta de luz", {"due": 0, "time": time(10, 0), "priority": "high"}),
        ("Regar as plantas", {"due": 0}),
        (
            "Pintar o quarto",
            {
                "start": 3,
                "due": 6,
                "location": "Quarto",
                "duration": 240,
                "steps": ["Comprar tinta", "Cobrir os móveis", "Pintar"],
            },
        ),
        ("Levar o lixo reciclável", {"due": 9, "time": time(19, 30)}),
        ("Consertar a torneira", {"done": True}),
    ],
    ("Trabalho", "blue"): [
        (
            "Reunião de planejamento",
            {"due": 1, "time": time(9, 0), "location": "Sala 2", "duration": 60},
        ),
        (
            "Enviar o relatório do mês",
            {"due": 4, "priority": "high", "tags": ["relatório"]},
        ),
        (
            "Revisar a apresentação",
            {"due": 4, "time": time(15, 0), "priority": "medium"},
        ),
        ("Responder os e-mails da semana", {"due": 12, "priority": "low"}),
        ("Organizar a pasta de contratos", {"done": True}),
    ],
    ("Mercado", "orange"): [
        ("Comprar água com gás", {"tags": ["bebidas"]}),
        ("Comprar pão", {}),
        ("Comprar frutas", {"due": 2}),
    ],
}


class Command(BaseCommand):
    help = "Cria a conta demo com listas e tarefas de exemplo no mês atual."

    @transaction.atomic
    def handle(self, *args, **options):
        User = get_user_model()
        if User.objects.filter(username="demo").exists():
            raise CommandError(
                "A conta demo já existe. Entre com ela ou apague o banco para recomeçar."
            )
        password = secrets.token_urlsafe(9)
        user = User.objects.create_user("demo", password=password)
        space = Space.create_personal(user)
        today = timezone.localdate()
        month_days = calendar.monthrange(today.year, today.month)[1]

        def day(offset):
            return today.replace(day=min(max(today.day + offset, 1), month_days))

        space.lists.all().delete()
        for (name, color), tasks in SAMPLE_LISTS.items():
            task_list = space.lists.create(name=name, color=color)
            for title, data in tasks:
                task = Task.objects.create(
                    task_list=task_list,
                    title=title,
                    status=space.first_status(completes=data.get("done", False)),
                    priority=data.get("priority", Task.Priority.NONE),
                    due_date="due" in data and day(data["due"]) or None,
                    due_time=data.get("time"),
                    start_date="start" in data
                    and min(day(data["start"]), day(data["due"]))
                    or None,
                    location=data.get("location", ""),
                    duration_minutes=data.get("duration"),
                    tags=data.get("tags", []),
                )
                for step in data.get("steps", []):
                    task.steps.create(title=step)
        Preferences.objects.update_or_create(
            user=user, defaults={"completions": ["task-created", "task-completed"]}
        )
        self.stdout.write(f"Conta criada. Usuário: demo  Senha: {password}")
