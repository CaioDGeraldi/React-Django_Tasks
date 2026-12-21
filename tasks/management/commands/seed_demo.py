import calendar
import secrets
from datetime import time, timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from tasks.models import Membership, Preferences, Space, Task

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
        ("Organizar a pasta de contratos", {"done": True, "done_days_ago": 30}),
    ],
    ("Mercado", "orange"): [
        ("Comprar água com gás", {"tags": ["bebidas"]}),
        ("Comprar pão", {}),
        ("Comprar frutas", {"due": 2}),
    ],
}


TEAM_TASKS = [
    ("Pedir o orçamento do piso", {"due": -1, "priority": "high"}, ["demo"]),
    ("Comprar a tinta da sala", {"due": 0}, ["bia"]),
    ("Contratar o eletricista", {"due": 3, "doing": True}, ["demo", "bia"]),
    ("Medir as janelas", {"due": 8}, []),
    ("Escolher os azulejos", {"done": True}, ["bia"]),
    ("Tirar o entulho", {"done": True, "done_days_ago": 20}, ["demo"]),
]

TEAM_COMMENTS = [
    ("Pedir o orçamento do piso", "demo", "Já liguei para duas lojas."),
    ("Pedir o orçamento do piso", "bia", "A terceira manda até sexta."),
    ("Comprar a tinta da sala", "bia", "Vou na loja amanhã cedo."),
]

TEAM_PEOPLE = [("bia", Membership.Role.MEMBER), ("davi", Membership.Role.READER)]


class Command(BaseCommand):
    help = "Cria as contas demo, bia e davi, com tarefas de exemplo no mês atual."

    @transaction.atomic
    def handle(self, *args, **options):
        User = get_user_model()
        usernames = ["demo", *(name for name, _ in TEAM_PEOPLE)]
        if User.objects.filter(username__in=usernames).exists():
            raise CommandError(
                "As contas de exemplo já existem. Entre com elas ou apague o banco para recomeçar."
            )
        passwords = {name: secrets.token_urlsafe(9) for name in usernames}
        people = {
            name: User.objects.create_user(name, password=passwords[name])
            for name in usernames
        }
        for person in people.values():
            Preferences.objects.create(
                user=person, completions=["task-created", "task-completed"]
            )
        user = people["demo"]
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
                self.backdate_completion(task, data)
        self.create_team(people, day)
        self.stdout.write("Contas criadas:")
        for name, role in [("demo", "Dono"), ("bia", "Membro"), ("davi", "Leitor")]:
            self.stdout.write(
                f"  {role} da Reforma: usuário {name}  senha {passwords[name]}"
            )

    def create_team(self, people, day):
        owner = people["demo"]
        for name, _ in TEAM_PEOPLE:
            Space.create_personal(people[name])
        team = Space.create_for(owner, "Reforma", personal=False)
        team.lists.update(name="Obra", color="lilac")
        for name, role in TEAM_PEOPLE:
            invitation = team.invite(owner, role)
            invitation.accept(people[name])
        obra = team.first_list()
        doing = team.statuses.create(name="Em andamento", completes=False, position=1)
        doing.place_after(team.first_status(completes=False))
        tasks = {}
        for title, data, assignees in TEAM_TASKS:
            task = Task.objects.create(
                task_list=obra,
                title=title,
                status=doing
                if data.get("doing")
                else team.first_status(completes=data.get("done", False)),
                priority=data.get("priority", Task.Priority.NONE),
                due_date="due" in data and day(data["due"]) or None,
            )
            task.assignees.set(people[name] for name in assignees)
            self.backdate_completion(task, data)
            tasks[title] = task
        for title, author, text in TEAM_COMMENTS:
            tasks[title].comments.create(author=people[author], text=text)
        changed = tasks["Comprar a tinta da sala"]
        before = changed.values()
        changed.priority = Task.Priority.MEDIUM
        changed.save()
        changed.record_changes(people["bia"], before)

    def backdate_completion(self, task, data):
        if "done_days_ago" in data:
            Task.objects.filter(pk=task.pk).update(
                completed_at=timezone.now() - timedelta(days=data["done_days_ago"])
            )
