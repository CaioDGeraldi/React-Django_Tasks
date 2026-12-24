from datetime import date, time, timedelta
from importlib import import_module

from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase
from django.utils import timezone

from .forms import read_entry
from .models import Comment, Invitation, Membership, Preferences, Space, Status, Task

board_migration = import_module("tasks.migrations.0004_task_board")

INERTIA = {"X-Inertia": "true", "X-Inertia-Version": "1.0"}


class AppTestCase(TestCase):
    def setUp(self):
        self.user = self.create_person("ana")
        self.space = self.user.spaces.get()
        self.todo = self.space.first_status(completes=False)
        self.feito = self.space.first_status(completes=True)
        self.casa = self.space.lists.create(name="Casa")
        self.client.force_login(self.user)

    def create_person(self, username):
        user = get_user_model().objects.create_user(
            username, password="senha-longa-de-teste"
        )
        Space.create_personal(user)
        return user

    def add_task(self, title, task_list=None, done=False, **fields):
        task_list = task_list or self.casa
        return Task.objects.create(
            task_list=task_list,
            title=title,
            status=task_list.space.first_status(completes=done),
            **fields,
        )

    def post_json(self, url, data=None):
        return self.client.post(
            url,
            data or {},
            content_type="application/json",
            headers={"Referer": "http://testserver/tarefas"},
        )

    def props(self, url):
        response = self.client.get(url, headers=INERTIA)
        self.assertEqual(response.status_code, 200)
        return response.json()["props"]

    def titles(self, url, key="tasks"):
        return [task["title"] for task in self.props(url)[key]]

    def session_errors(self):
        return self.client.session.get("errors", {})


class AccessTests(AppTestCase):
    def test_a_person_does_not_read_change_or_delete_another_persons_space_list_or_task_even_with_the_id(
        self,
    ):
        other = self.create_person("bia")
        other_space = other.spaces.get()
        other_list = other_space.lists.create(name="Particular")
        other_task = self.add_task("Segredo", task_list=other_list)
        other_step = other_task.steps.create(title="Passo secreto")
        other_status = other_space.first_status(completes=False)

        reads = [
            f"/tarefas/{other_task.id}",
            f"/listas/{other_list.id}",
            f"/situacoes/{other_status.id}",
            f"/espacos/{other_space.id}/parametros",
            f"/espacos/{other_space.id}/parametros/listas",
        ]
        for url in reads:
            self.assertEqual(self.client.get(url).status_code, 404, url)
        writes = [
            f"/listas/{other_list.id}/salvar",
            f"/espacos/{other_space.id}/parametros/listas/criar",
            f"/tarefas/{other_task.id}/salvar",
            f"/tarefas/{other_task.id}/concluir",
            f"/tarefas/{other_task.id}/etapas",
            f"/etapas/{other_step.id}/salvar",
            f"/etapas/{other_step.id}/excluir",
            f"/tarefas/{other_task.id}/excluir",
            f"/listas/{other_list.id}/excluir",
        ]
        for url in writes:
            self.assertEqual(
                self.client.post(
                    url, {"title": "Invadido", "name": "Invadido"}
                ).status_code,
                404,
                url,
            )
        self.post_json("/tarefas/concluir", {"ids": [other_task.id]})
        self.post_json(
            "/tarefas/mover", {"ids": [other_task.id], "status": self.feito.id}
        )
        self.assertNotIn("Segredo", self.titles("/tarefas?situacao=todas"))
        other_task.refresh_from_db()
        self.assertEqual(
            (other_task.title, other_task.status), ("Segredo", other_status)
        )
        self.assertTrue(other_task.steps.filter(title="Passo secreto").exists())
        self.assertTrue(other_space.lists.filter(name="Particular").exists())
        self.assertFalse(other_space.lists.filter(name="Invadido").exists())

    def test_creating_the_account_creates_the_personal_space_with_the_person_as_owner_the_statuses_a_fazer_and_feito_and_a_list(
        self,
    ):
        self.client.logout()
        response = self.client.post(
            "/criar-conta", {"username": "caio", "password1": "uma-senha-boa-42"}
        )
        self.assertEqual(response.status_code, 302)
        user = get_user_model().objects.get(username="caio")
        space = user.spaces.get()
        self.assertTrue(space.personal)
        self.assertTrue(space.is_owner(user))
        self.assertEqual(space.memberships.count(), 1)
        self.assertEqual(
            [(s.name, s.completes) for s in space.statuses.all()],
            [("A fazer", False), ("Feito", True)],
        )
        self.assertEqual(space.lists.count(), 1)

    def test_without_signing_in_every_page_leads_to_the_login(self):
        task = self.add_task("Algo")
        self.client.logout()
        base = f"/espacos/{self.space.id}/parametros"
        pages = [
            "/",
            "/inicio",
            "/tarefas",
            "/tarefas?visao=calendario",
            f"/tarefas/{task.id}",
            "/aparencia",
            base,
            f"{base}/situacoes",
            f"{base}/listas",
            f"{base}/campos",
            f"/situacoes/{self.todo.id}",
            f"/listas/{self.casa.id}",
        ]
        for url in pages:
            response = self.client.get(url)
            self.assertEqual(response.status_code, 302, url)
            self.assertTrue(response["Location"].startswith("/entrar"), url)
        self.assertEqual(
            self.client.post(f"/tarefas/{task.id}/excluir").status_code, 302
        )
        self.assertTrue(Task.objects.filter(pk=task.pk).exists())

    def test_deleting_by_get_is_refused(self):
        task = self.add_task("Algo")
        step = task.steps.create(title="Etapa")
        extra = self.space.statuses.create(name="Revisão", position=3)
        for url in [
            f"/tarefas/{task.id}/excluir",
            f"/listas/{self.casa.id}/excluir",
            f"/situacoes/{extra.id}/excluir",
            f"/etapas/{step.id}/excluir",
        ]:
            self.assertEqual(self.client.get(url).status_code, 405, url)
        self.assertTrue(Task.objects.filter(pk=task.pk).exists())
        self.assertTrue(self.space.lists.filter(pk=self.casa.pk).exists())
        self.assertTrue(Status.objects.filter(pk=extra.pk).exists())
        self.assertTrue(task.steps.filter(pk=step.pk).exists())


class TaskRuleTests(AppTestCase):
    def save_task(self, task, **changes):
        return self.post_json(f"/tarefas/{task.id}/salvar", changes)

    def test_a_task_without_a_title_is_refused_and_what_was_typed_stays(self):
        response = self.post_json(
            "/tarefas/criar", {"title": "  ", "due_date": "2026-12-10"}
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.session_errors(), {"title": "Informe um título."})
        self.assertFalse(Task.objects.exists())

        task = self.add_task("Original")
        self.save_task(task, title="", priority="high")
        task.refresh_from_db()
        self.assertEqual((task.title, task.priority), ("Original", "none"))
        self.assertEqual(self.session_errors(), {"title": "Informe um título."})

    def test_completing_goes_to_the_first_completing_status_and_reopening_to_the_first_non_completing(
        self,
    ):
        self.space.statuses.all().delete()
        doing = self.space.statuses.create(name="Fazendo", position=1)
        self.space.statuses.create(name="Esperando", position=2)
        archived = self.space.statuses.create(
            name="Arquivada", position=3, completes=True
        )
        self.space.statuses.create(name="Cancelada", position=4, completes=True)
        task = self.add_task("Revisar")

        self.client.post(f"/tarefas/{task.id}/concluir")
        task.refresh_from_db()
        self.assertEqual(task.status, archived)
        self.client.post(f"/tarefas/{task.id}/reabrir")
        task.refresh_from_db()
        self.assertEqual(task.status, doing)

    def test_completing_several_by_the_selection_completes_only_the_selected(self):
        first = self.add_task("Primeira")
        second = self.add_task("Segunda")
        kept = self.add_task("Fica")
        self.post_json("/tarefas/concluir", {"ids": [first.id, second.id]})
        self.assertEqual(
            {t.title: t.done for t in Task.objects.select_related("status")},
            {first.title: True, second.title: True, kept.title: False},
        )

    def test_a_status_with_tasks_cannot_be_deleted(self):
        review = self.space.statuses.create(name="Revisão", position=3)
        Task.objects.create(task_list=self.casa, title="Em revisão", status=review)
        self.client.post(f"/situacoes/{review.id}/excluir")
        self.assertTrue(Status.objects.filter(pk=review.pk).exists())
        self.assertIn("status", self.session_errors())

    def test_the_space_is_never_left_without_a_completing_status_or_without_a_non_completing_status(
        self,
    ):
        self.client.post(f"/situacoes/{self.feito.id}/excluir")
        self.assertTrue(Status.objects.filter(pk=self.feito.pk).exists())
        self.client.post(f"/situacoes/{self.todo.id}/excluir")
        self.assertTrue(Status.objects.filter(pk=self.todo.pk).exists())
        self.post_json(
            f"/situacoes/{self.feito.id}/salvar",
            {"name": "Feito", "completes": False, "after": str(self.todo.id)},
        )
        self.feito.refresh_from_db()
        self.assertTrue(self.feito.completes)
        self.post_json(
            f"/situacoes/{self.todo.id}/salvar",
            {"name": "A fazer", "completes": True, "after": ""},
        )
        self.todo.refresh_from_db()
        self.assertFalse(self.todo.completes)

        second = self.space.statuses.create(
            name="Cancelada", position=3, completes=True
        )
        self.client.post(f"/situacoes/{second.id}/excluir")
        self.assertFalse(Status.objects.filter(pk=second.pk).exists())

    def test_delete_status_does_not_appear_on_a_status_with_tasks_nor_on_the_only_completing_or_the_only_non_completing(
        self,
    ):
        def can_delete(status):
            return self.props(f"/situacoes/{status.id}")["status"]["canDelete"]

        waiting = self.space.statuses.create(name="Esperando", position=3)
        self.assertFalse(can_delete(self.feito))
        self.assertTrue(can_delete(waiting))
        self.assertTrue(can_delete(self.todo))
        Task.objects.create(task_list=self.casa, title="Esperando", status=waiting)
        self.assertFalse(can_delete(waiting))
        waiting.tasks.all().delete()
        waiting.delete()
        self.assertFalse(can_delete(self.todo))

    def test_comes_after_puts_the_status_right_after_the_chosen_one_and_at_the_start_puts_it_first(
        self,
    ):
        waiting = self.space.statuses.create(name="Esperando", position=3)

        def order():
            return list(self.space.statuses.values_list("name", flat=True))

        self.post_json(
            f"/situacoes/{waiting.id}/salvar",
            {"name": "Esperando", "after": str(self.todo.id)},
        )
        self.assertEqual(order(), ["A fazer", "Esperando", "Feito"])
        self.post_json(
            f"/situacoes/{waiting.id}/salvar", {"name": "Esperando", "after": ""}
        )
        self.assertEqual(order(), ["Esperando", "A fazer", "Feito"])
        self.assertEqual(
            self.props(f"/situacoes/{self.todo.id}")["status"]["afterId"],
            str(waiting.id),
        )

    def test_overdue_and_due_today_on_the_home_bring_no_completed(self):
        today = timezone.localdate()
        self.add_task("Vence hoje", due_date=today)
        self.add_task("Atrasada", due_date=today - timedelta(days=3))
        self.add_task("Amanhã", due_date=today + timedelta(days=1))
        self.add_task("Feita hoje", due_date=today, done=True)
        self.add_task("Feita atrasada", due_date=today - timedelta(days=1), done=True)
        props = self.props("/inicio")
        self.assertEqual([t["title"] for t in props["overdue"]], ["Atrasada"])
        self.assertEqual([t["title"] for t in props["dueToday"]], ["Vence hoje"])

    def test_important_shows_only_the_high_priority_pending_tasks(self):
        work = self.space.lists.create(name="Trabalho")
        self.add_task("Alta da casa", priority="high")
        self.add_task("Alta do trabalho", task_list=work, priority="high")
        self.add_task("Média", priority="medium")
        self.add_task("Alta feita", priority="high", done=True)
        self.assertEqual(
            sorted(t["title"] for t in self.props("/inicio")["important"]),
            ["Alta da casa", "Alta do trabalho"],
        )
        self.assertEqual(
            sorted(self.titles("/tarefas?prioridade=alta")),
            ["Alta da casa", "Alta do trabalho"],
        )

    def test_the_with_date_filter_shows_only_the_pending_tasks_with_a_due_date(self):
        today = timezone.localdate()
        self.add_task("Com data", due_date=today + timedelta(days=5))
        self.add_task("Atrasada", due_date=today - timedelta(days=1))
        self.add_task("Sem data")
        self.add_task("Só início", start_date=today)
        self.add_task("Feita com data", due_date=today, done=True)
        self.assertEqual(
            self.titles("/tarefas?vencimento=com-data"), ["Atrasada", "Com data"]
        )

    def test_the_table_opens_with_only_pending_tasks_and_the_status_filter_shows_the_completed(
        self,
    ):
        self.add_task("Pendente")
        self.add_task("Concluída", done=True)
        self.assertEqual(self.titles("/tarefas"), ["Pendente"])
        self.assertEqual(self.titles("/tarefas?situacao=concluidas"), ["Concluída"])
        self.assertEqual(
            self.titles(f"/tarefas?situacao={self.feito.id}"), ["Concluída"]
        )
        self.assertEqual(
            sorted(self.titles("/tarefas?situacao=todas")), ["Concluída", "Pendente"]
        )

    def test_a_start_after_the_due_date_is_refused(self):
        task = self.add_task("Viagem")
        self.save_task(task, due_date="2026-12-10", start_date="2026-12-11")
        task.refresh_from_db()
        self.assertEqual((task.due_date, task.start_date), (None, None))
        self.assertEqual(
            self.session_errors(), {"start_date": "Escolha um início até o vencimento."}
        )
        self.save_task(task, due_date="2026-12-10", start_date="2026-12-10")
        task.refresh_from_db()
        self.assertEqual(task.start_date, date(2026, 12, 10))

    def test_a_time_without_a_due_date_is_refused(self):
        task = self.add_task("Ligar")
        self.save_task(task, due_time="14:30")
        task.refresh_from_db()
        self.assertIsNone(task.due_time)
        self.assertEqual(
            self.session_errors(),
            {"due_time": "Escolha o vencimento para pôr um horário."},
        )

    def test_the_month_calendar_brings_the_pending_tasks_dated_in_that_month_including_those_started_before_and_ending_in_it_and_no_completed(
        self,
    ):
        self.add_task("No mês", due_date=date(2026, 12, 15))
        self.add_task(
            "Começou antes", start_date=date(2026, 11, 28), due_date=date(2026, 12, 2)
        )
        self.add_task(
            "Atravessa o mês", start_date=date(2026, 11, 20), due_date=date(2027, 1, 5)
        )
        self.add_task("Outro mês", due_date=date(2027, 1, 3))
        self.add_task(
            "Terminou antes", start_date=date(2026, 11, 1), due_date=date(2026, 11, 30)
        )
        self.add_task("Concluída no mês", due_date=date(2026, 12, 15), done=True)
        self.add_task("Sem data")
        for url in [
            "/tarefas?visao=calendario&mes=2026-12",
            "/tarefas?visao=calendario&mes=2026-12&situacao=todas",
        ]:
            events = self.props(url)["events"]
            self.assertEqual(
                sorted(e["title"] for e in events),
                ["Atravessa o mês", "Começou antes", "No mês"],
                url,
            )
        started = next(e for e in events if e["title"] == "Começou antes")
        self.assertEqual(
            (started["start"], started["end"]), ("2026-11-28", "2026-12-02")
        )

    def test_a_field_turned_off_in_the_parameters_disappears_from_the_task_page_and_the_stored_value_stays(
        self,
    ):
        task = self.add_task("Reunião", location="Sala 2", tags=["equipe"])
        self.post_json(
            f"/espacos/{self.space.id}/parametros/campos/salvar",
            {"location": False, "duration": True, "tags": True},
        )
        detail = self.props(f"/tarefas/{task.id}")["task"]
        self.assertNotIn("location", detail)
        self.assertEqual(detail["tags"], ["equipe"])
        self.save_task(task, title="Reunião geral", location="")
        task.refresh_from_db()
        self.assertEqual((task.title, task.location), ("Reunião geral", "Sala 2"))

    def test_deleting_the_list_deletes_its_tasks_and_no_other(self):
        work = self.space.lists.create(name="Trabalho")
        self.add_task("Da casa")
        self.add_task("Outra da casa")
        kept = self.add_task("Do trabalho", task_list=work)
        self.assertEqual(self.props(f"/listas/{self.casa.id}")["list"]["taskCount"], 2)
        self.client.post(f"/listas/{self.casa.id}/excluir")
        self.assertEqual(
            list(Task.objects.values_list("title", flat=True)), [kept.title]
        )
        self.assertFalse(self.space.lists.filter(name="Casa").exists())

    def test_the_last_list_of_the_space_cannot_be_deleted(self):
        self.space.lists.exclude(pk=self.casa.pk).delete()
        self.add_task("Fica")
        self.client.post(f"/listas/{self.casa.id}/excluir")
        self.assertTrue(self.space.lists.filter(pk=self.casa.pk).exists())
        self.assertTrue(Task.objects.filter(title="Fica").exists())
        self.assertEqual(
            self.session_errors(), {"list": "O espaço precisa de pelo menos uma lista."}
        )

    def test_a_task_created_without_a_list_goes_to_the_first_list_of_the_space(self):
        self.space.lists.create(name="Trabalho")
        self.post_json("/tarefas/criar", {"title": "Sem lista", "task_list": ""})
        self.assertEqual(Task.objects.get(title="Sem lista").task_list, self.casa)

    def test_the_only_list_of_the_space_does_not_show_delete(self):
        def can_delete():
            return self.props(f"/listas/{self.casa.id}")["list"]["canDelete"]

        self.assertTrue(can_delete())
        self.space.lists.exclude(pk=self.casa.pk).delete()
        self.assertFalse(can_delete())

    def test_searching_agua_finds_agua_with_accent_in_the_title_and_in_the_tags(self):
        self.add_task("Comprar Água")
        self.add_task("Trocar o filtro", tags=["ÁGUA"])
        self.add_task("Comprar pão")
        self.assertEqual(
            sorted(self.titles("/tarefas?busca=agua")),
            ["Comprar Água", "Trocar o filtro"],
        )


class TeamTestCase(AppTestCase):
    def setUp(self):
        super().setUp()
        self.owner = self.user
        self.member = self.create_person("bia")
        self.reader = self.create_person("davi")
        self.team = Space.create_for(self.owner, "Obra", personal=False)
        for person, role in [
            (self.member, Membership.Role.MEMBER),
            (self.reader, Membership.Role.READER),
        ]:
            Membership.objects.create(space=self.team, user=person, role=role)
        for person in self.everyone():
            Preferences.objects.update_or_create(
                user=person, defaults={"active_space": self.team}
            )
        self.obra = self.team.first_list()
        self.task = self.add_task("Comprar cimento", task_list=self.obra)

    def everyone(self):
        return [self.owner, self.member, self.reader]

    def by_role(self, owner, member, reader):
        return [(self.owner, owner), (self.member, member), (self.reader, reader)]

    def as_person(self, person):
        self.client.force_login(person)

    def membership(self, person):
        return self.team.memberships.get(user=person)

    def assert_status(self, response, allowed, url=""):
        self.assertEqual(response.status_code, 302 if allowed else 403, url)


class PermissionTests(TeamTestCase):
    def test_every_role_sees_the_lists_tasks_comments_and_history(self):
        self.task.comments.create(author=self.owner, text="Já pedi orçamento")
        self.post_json(f"/tarefas/{self.task.id}/salvar", {"title": "Comprar areia"})
        for person in self.everyone():
            self.as_person(person)
            self.assertIn("Comprar areia", self.titles("/tarefas"))
            props = self.props(f"/tarefas/{self.task.id}")
            self.assertEqual(
                [c["text"] for c in props["comments"]], ["Já pedi orçamento"]
            )
            self.assertEqual(len(props["history"]), 1)

    def test_every_role_sees_the_team_page_with_members_and_roles(self):
        for person in self.everyone():
            self.as_person(person)
            members = self.props(f"/espacos/{self.team.id}/equipe")["members"]
            self.assertEqual(
                [(m["name"], m["role"]) for m in members],
                [("ana", "Dono"), ("bia", "Membro"), ("davi", "Leitor")],
            )

    def test_owner_and_member_open_the_lists_section_of_the_parameters_and_the_reader_does_not(
        self,
    ):
        base = f"/espacos/{self.team.id}/parametros"
        for person, allowed in self.by_role(True, True, False):
            self.as_person(person)
            for url in [base, f"{base}/listas", f"/listas/{self.obra.id}"]:
                code = self.client.get(url).status_code
                self.assertEqual(code, 200 if allowed else 403, url)

    def test_owner_and_member_create_rename_and_delete_lists_and_the_reader_does_not(
        self,
    ):
        for person, allowed in self.by_role(True, True, False):
            self.as_person(person)
            name = f"Lista de {person.username}"
            created = self.post_json(
                f"/espacos/{self.team.id}/parametros/listas/criar",
                {"name": name, "color": "green"},
            )
            self.assert_status(created, allowed)
            extra = self.team.lists.create(name="Extra")
            renamed = self.post_json(
                f"/listas/{extra.id}/salvar", {"name": "Nova", "color": "blue"}
            )
            self.assert_status(renamed, allowed)
            deleted = self.post_json(f"/listas/{extra.id}/excluir")
            self.assert_status(deleted, allowed)
            self.assertEqual(self.team.lists.filter(name=name).exists(), allowed)
            self.assertEqual(self.team.lists.filter(pk=extra.pk).exists(), not allowed)
            self.team.lists.filter(pk=extra.pk).delete()

    def test_owner_and_member_create_edit_complete_and_delete_tasks_and_the_reader_does_not(
        self,
    ):
        for person, allowed in self.by_role(True, True, False):
            self.as_person(person)
            title = f"Tarefa de {person.username}"
            self.assert_status(
                self.post_json("/tarefas/criar", {"title": title}), allowed
            )
            task = self.add_task("Rebocar", task_list=self.obra)
            step = task.steps.create(title="Misturar")
            requests = [
                (f"/tarefas/{task.id}/salvar", {"title": "Rebocar a parede"}),
                (f"/tarefas/{task.id}/concluir", {}),
                (f"/tarefas/{task.id}/reabrir", {}),
                ("/tarefas/concluir", {"ids": [task.id]}),
                ("/tarefas/mover", {"ids": [task.id], "status": task.status_id}),
                (f"/tarefas/{task.id}/etapas", {"title": "Aplicar"}),
                (f"/etapas/{step.id}/salvar", {"title": "Misturar bem"}),
                (f"/etapas/{step.id}/concluir", {}),
                (f"/etapas/{step.id}/excluir", {}),
                (f"/tarefas/{task.id}/excluir", {}),
            ]
            for url, data in requests:
                self.assert_status(self.post_json(url, data), allowed, url)
            self.assertEqual(Task.objects.filter(title=title).exists(), allowed)
            if not allowed:
                task.refresh_from_db()
                self.assertEqual(
                    (task.title, task.done, task.steps.get().title),
                    ("Rebocar", False, "Misturar"),
                )
            self.assertEqual(Task.objects.filter(pk=task.pk).exists(), not allowed)

    def test_owner_and_member_can_be_assignees_and_the_reader_cannot(self):
        for person, allowed in self.by_role(True, True, False):
            response = self.post_json(
                f"/tarefas/{self.task.id}/salvar", {"assignees": [person.id]}
            )
            self.assertEqual(response.status_code, 302)
            self.assertEqual(self.task.assignees.filter(pk=person.pk).exists(), allowed)
            if not allowed:
                self.assertIn("assignees", self.session_errors())

    def test_owner_and_member_set_the_assignees_and_the_reader_does_not(self):
        for person, allowed in self.by_role(True, True, False):
            self.task.assignees.clear()
            self.as_person(person)
            response = self.post_json(
                f"/tarefas/{self.task.id}/salvar", {"assignees": [self.member.id]}
            )
            self.assert_status(response, allowed)
            self.assertEqual(self.task.assignees.exists(), allowed)

    def test_owner_and_member_comment_and_the_reader_does_not(self):
        for person, allowed in self.by_role(True, True, False):
            self.as_person(person)
            response = self.post_json(
                f"/tarefas/{self.task.id}/comentarios", {"text": person.username}
            )
            self.assert_status(response, allowed)
            self.assertEqual(
                self.task.comments.filter(text=person.username).exists(), allowed
            )

    def test_owner_and_member_delete_their_own_comment(self):
        for person in [self.owner, self.member]:
            self.as_person(person)
            comment = self.task.comments.create(author=person, text="Meu")
            self.assert_status(
                self.post_json(f"/comentarios/{comment.id}/excluir"), True
            )
            self.assertFalse(Comment.objects.filter(pk=comment.pk).exists())

    def test_only_the_owner_deletes_another_persons_comment(self):
        for person, allowed in self.by_role(True, False, False):
            self.as_person(person)
            author = self.member if person == self.owner else self.owner
            comment = self.task.comments.create(author=author, text="De outra pessoa")
            self.assert_status(
                self.post_json(f"/comentarios/{comment.id}/excluir"), allowed
            )
            self.assertEqual(Comment.objects.filter(pk=comment.pk).exists(), not allowed)

    def test_the_comment_comes_marked_as_deletable_for_the_author_and_for_the_space_owner(
        self,
    ):
        self.task.comments.create(author=self.member, text="Da bia")
        for person, deletable in self.by_role(True, True, False):
            self.as_person(person)
            comments = self.props(f"/tarefas/{self.task.id}")["comments"]
            self.assertEqual([c["deletable"] for c in comments], [deletable])

    def test_only_the_owner_opens_and_edits_the_parameters_beyond_the_lists(self):
        done = self.team.first_status(completes=True)
        base = f"/espacos/{self.team.id}/parametros"
        self.as_person(self.member)
        self.assertTrue(self.props(base)["onlyLists"])
        self.as_person(self.owner)
        self.assertFalse(self.props(base)["onlyLists"])
        for person, allowed in self.by_role(True, False, False):
            self.as_person(person)
            for url in [
                f"{base}/situacoes",
                f"{base}/campos",
                f"/situacoes/{done.id}",
            ]:
                code = self.client.get(url).status_code
                self.assertEqual(code, 200 if allowed else 403, url)
            for url, data in [
                (f"{base}/situacoes/criar", {"name": "Nova"}),
                (f"/situacoes/{done.id}/salvar", {"name": "Pronto", "completes": True}),
                (f"{base}/campos/salvar", {"location": True}),
            ]:
                self.assert_status(self.post_json(url, data), allowed, url)
            self.assertEqual(self.team.statuses.filter(name="Nova").exists(), allowed)
            self.team.statuses.filter(name="Nova").delete()
        self.as_person(self.member)
        self.assert_status(self.post_json(f"/situacoes/{done.id}/excluir"), False)
        self.assertTrue(Status.objects.filter(pk=done.pk).exists())

    def test_only_the_owner_creates_and_cancels_invitations(self):
        for person, allowed in self.by_role(True, False, False):
            self.as_person(person)
            created = self.post_json(
                f"/espacos/{self.team.id}/convites/criar", {"role": "member"}
            )
            self.assert_status(created, allowed)
            invitation = self.team.invite(self.owner, Membership.Role.MEMBER)
            canceled = self.post_json(
                f"/espacos/{self.team.id}/convites/cancelar", {"ids": [invitation.id]}
            )
            self.assert_status(canceled, allowed)
            invitation.refresh_from_db()
            self.assertEqual(invitation.canceled_at is not None, allowed)
        self.assertEqual(self.team.invitations.count(), 4)

    def test_only_the_owner_changes_roles_and_removes_people(self):
        guest = self.create_person("eva")
        guest_membership = Membership.objects.create(
            space=self.team, user=guest, role=Membership.Role.MEMBER
        )
        for person, allowed in self.by_role(True, False, False):
            self.as_person(person)
            page = self.client.get(f"/espacos/{self.team.id}/equipe/{guest_membership.id}")
            self.assertEqual(page.status_code, 200 if allowed else 403)
            changed = self.post_json(
                f"/membros/{guest_membership.id}/papel", {"role": "reader"}
            )
            self.assert_status(changed, allowed)
            guest_membership.refresh_from_db()
            self.assertEqual(guest_membership.role == "reader", allowed)
            if allowed:
                guest_membership.role = Membership.Role.MEMBER
                guest_membership.save()
        for person in [self.member, self.reader]:
            self.as_person(person)
            self.assert_status(
                self.post_json(f"/membros/{guest_membership.id}/remover"), False
            )
            self.assertTrue(Membership.objects.filter(pk=guest_membership.pk).exists())
        self.as_person(self.owner)
        self.assert_status(
            self.post_json(f"/membros/{guest_membership.id}/remover"), True
        )
        self.assertFalse(Membership.objects.filter(pk=guest_membership.pk).exists())

    def test_only_the_owner_sees_the_space_record(self):
        for person, allowed in self.by_role(True, False, False):
            self.as_person(person)
            props = self.props(f"/espacos/{self.team.id}/equipe")
            self.assertEqual("events" in props, allowed)
            self.assertEqual("invitations" in props, allowed)

    def test_only_the_owner_renames_and_deletes_the_space(self):
        for person, allowed in self.by_role(True, False, False):
            self.as_person(person)
            renamed = self.post_json(
                f"/espacos/{self.team.id}/salvar", {"name": f"Obra de {person}"}
            )
            self.assert_status(renamed, allowed)
            self.team.refresh_from_db()
            self.assertEqual(self.team.name == f"Obra de {person}", allowed)
        for person in [self.member, self.reader]:
            self.as_person(person)
            self.assert_status(self.post_json(f"/espacos/{self.team.id}/excluir"), False)
            self.assertTrue(Space.objects.filter(pk=self.team.pk).exists())
        self.as_person(self.owner)
        self.assert_status(self.post_json(f"/espacos/{self.team.id}/excluir"), True)
        self.assertFalse(Space.objects.filter(pk=self.team.pk).exists())

    def test_every_role_leaves_the_space_and_the_owner_only_if_not_the_last(self):
        self.as_person(self.owner)
        self.post_json(f"/espacos/{self.team.id}/sair")
        self.assertTrue(self.team.memberships.filter(user=self.owner).exists())
        self.assertIn("member", self.session_errors())
        for person in [self.member, self.reader]:
            self.as_person(person)
            self.assert_status(self.post_json(f"/espacos/{self.team.id}/sair"), True)
            self.assertFalse(self.team.memberships.filter(user=person).exists())
        second = self.create_person("eva")
        Membership.objects.create(space=self.team, user=second, role="owner")
        self.as_person(self.owner)
        self.assert_status(self.post_json(f"/espacos/{self.team.id}/sair"), True)
        self.assertFalse(self.team.memberships.filter(user=self.owner).exists())


class TeamRuleTests(TeamTestCase):
    def test_whoever_is_not_in_the_space_sees_nothing_of_it_even_with_the_id(self):
        outsider = self.create_person("zeca")
        comment = self.task.comments.create(author=self.owner, text="Interno")
        membership = self.membership(self.member)
        invitation = self.team.invite(self.owner, Membership.Role.MEMBER)
        self.as_person(outsider)
        for url in [
            f"/espacos/{self.team.id}/equipe",
            f"/espacos/{self.team.id}/equipe/{membership.id}",
            f"/tarefas/{self.task.id}",
            f"/espacos/{self.team.id}/parametros",
        ]:
            self.assertEqual(self.client.get(url).status_code, 404, url)
        for url, data in [
            ("/espacos/ativo", {"space": self.team.id}),
            (f"/espacos/{self.team.id}/salvar", {"name": "Invadido"}),
            (f"/espacos/{self.team.id}/excluir", {}),
            (f"/espacos/{self.team.id}/sair", {}),
            (f"/espacos/{self.team.id}/convites/criar", {"role": "owner"}),
            (f"/espacos/{self.team.id}/convites/cancelar", {"ids": [invitation.id]}),
            (f"/membros/{membership.id}/papel", {"role": "owner"}),
            (f"/membros/{membership.id}/remover", {}),
            (f"/tarefas/{self.task.id}/comentarios", {"text": "Invadido"}),
            (f"/comentarios/{comment.id}/excluir", {}),
        ]:
            self.assertEqual(self.post_json(url, data).status_code, 404, url)
        self.team.refresh_from_db()
        self.assertEqual(self.team.name, "Obra")
        self.assertEqual(self.team.memberships.count(), 3)
        self.assertTrue(Comment.objects.filter(pk=comment.pk).exists())
        self.assertNotIn("Comprar cimento", self.titles("/tarefas?situacao=todas"))

    def active_space_name(self):
        return next(s["name"] for s in self.props("/inicio")["spaces"] if s["active"])

    def space_pages(self):
        base = f"/espacos/{self.team.id}"
        todo = self.team.first_status(completes=False)
        return [
            f"/tarefas/{self.task.id}",
            f"{base}/equipe",
            f"{base}/equipe/{self.membership(self.member).id}",
            f"{base}/parametros",
            f"{base}/parametros/listas",
            f"{base}/parametros/situacoes",
            f"{base}/parametros/campos",
            f"/listas/{self.team.lists.first().id}",
            f"/situacoes/{todo.id}",
        ]

    def test_opening_a_page_of_another_space_makes_that_space_the_active_one(self):
        self.as_person(self.owner)
        for url in self.space_pages():
            self.post_json("/espacos/ativo", {"space": self.owner.spaces.get(personal=True).id})
            spaces = self.props(url)["spaces"]
            self.assertEqual([s["id"] for s in spaces if s["active"]], [self.team.id], url)
            self.assertEqual(self.active_space_name(), self.team.name, url)

    def test_opening_a_page_of_a_space_the_person_is_not_in_does_not_change_the_active_space(
        self,
    ):
        outsider = self.create_person("zeca")
        other = Space.create_for(outsider, "Oficina", personal=False)
        self.as_person(outsider)
        self.post_json("/espacos/ativo", {"space": other.id})
        for url in self.space_pages():
            self.assertEqual(self.client.get(url).status_code, 404, url)
            self.assertEqual(
                Preferences.objects.get(user=outsider).active_space, other, url
            )

    def test_opening_a_page_refused_by_role_does_not_change_the_active_space(self):
        self.as_person(self.reader)
        personal = self.reader.spaces.get(personal=True)
        for url in self.space_pages()[2:]:
            with self.subTest(url=url):
                self.post_json("/espacos/ativo", {"space": personal.id})
                self.assertEqual(self.client.get(url).status_code, 403)
                self.assertEqual(
                    Preferences.objects.get(user=self.reader).active_space, personal
                )

    def test_the_last_owner_neither_leaves_nor_is_demoted(self):
        own = self.membership(self.owner)
        self.post_json(f"/membros/{own.id}/papel", {"role": "member"})
        self.assertIn("role", self.session_errors())
        self.post_json(f"/membros/{own.id}/remover")
        self.post_json(f"/espacos/{self.team.id}/sair")
        own.refresh_from_db()
        self.assertEqual(own.role, Membership.Role.OWNER)

    def test_the_personal_space_accepts_neither_invitation_nor_deletion(self):
        with self.assertRaises(ValidationError):
            self.space.invite(self.owner, Membership.Role.MEMBER)
        for url, data in [
            (f"/espacos/{self.space.id}/convites/criar", {"role": "member"}),
            (f"/espacos/{self.space.id}/excluir", {}),
        ]:
            self.assertEqual(self.post_json(url, data).status_code, 404, url)
        self.assertEqual(self.client.get(f"/espacos/{self.space.id}/equipe").status_code, 404)
        self.assertTrue(Space.objects.filter(pk=self.space.pk).exists())
        self.assertFalse(self.space.invitations.exists())

    def test_an_expired_canceled_or_used_invitation_is_refused(self):
        guest = self.create_person("eva")
        expired = self.team.invite(self.owner, Membership.Role.MEMBER)
        expired.expires_at = timezone.now() - timedelta(minutes=1)
        expired.save()
        canceled = self.team.invite(self.owner, Membership.Role.MEMBER)
        canceled.cancel(self.owner)
        used = self.team.invite(self.owner, Membership.Role.MEMBER)
        used.accept(self.create_person("fabio"))
        self.as_person(guest)
        for invitation in [expired, canceled, used]:
            self.assertTrue(
                self.props(f"/convites/{invitation.token}")["problem"], invitation
            )
            self.post_json(f"/convites/{invitation.token}/aceitar")
            self.assertIn("invitation", self.session_errors())
            self.assertFalse(self.team.memberships.filter(user=guest).exists())

    def test_the_invitation_gives_the_chosen_role_and_serves_one_person_only(self):
        invitation = self.team.invite(self.owner, Membership.Role.READER)
        first, second = self.create_person("eva"), self.create_person("fabio")
        self.as_person(first)
        self.assertEqual(
            self.post_json(f"/convites/{invitation.token}/aceitar")["Location"], "/inicio"
        )
        self.assertEqual(self.team.role_of(first), Membership.Role.READER)
        self.assertTrue(
            next(s for s in self.props("/inicio")["spaces"] if s["active"])["id"]
            == self.team.id
        )
        self.as_person(second)
        self.post_json(f"/convites/{invitation.token}/aceitar")
        self.assertIsNone(self.team.role_of(second))
        member_invitation = self.team.invite(self.owner, Membership.Role.MEMBER)
        self.as_person(self.reader)
        self.post_json(f"/convites/{member_invitation.token}/aceitar")
        self.assertEqual(self.team.role_of(self.reader), Membership.Role.READER)

    def test_an_invitation_opened_before_another_person_used_it_is_refused(self):
        invitation = self.team.invite(self.owner, Membership.Role.MEMBER)
        opened_by_eva = Invitation.objects.get(pk=invitation.pk)
        opened_by_fabio = Invitation.objects.get(pk=invitation.pk)
        eva, fabio = self.create_person("eva"), self.create_person("fabio")
        opened_by_eva.accept(eva)
        with self.assertRaises(ValidationError):
            opened_by_fabio.accept(fabio)
        self.assertIsNone(self.team.role_of(fabio))

    def test_whoever_leaves_loses_access_at_once_and_stops_being_assignee_of_the_space_tasks(
        self,
    ):
        done = self.add_task("Comprar areia", task_list=self.obra, done=True)
        for task in [self.task, done]:
            task.assignees.add(self.member)
        self.as_person(self.member)
        self.post_json(f"/espacos/{self.team.id}/sair")
        self.assertEqual(self.client.get(f"/tarefas/{self.task.id}").status_code, 404)
        self.assertEqual(
            self.client.get(f"/espacos/{self.team.id}/equipe").status_code, 404
        )
        self.assertFalse(self.member.assigned_tasks.exists())
        self.task.comments.create(author=self.owner, text="Ok")
        self.as_person(self.owner)
        history = self.props(f"/tarefas/{self.task.id}")["history"]
        self.assertEqual(
            [(h["who"], h["what"]) for h in history],
            [("bia", "tirou bia dos responsáveis")],
        )

    def test_removed_from_the_active_space_the_person_goes_back_to_the_personal_space(
        self,
    ):
        self.post_json(f"/membros/{self.membership(self.member).id}/remover")
        self.as_person(self.member)
        active = next(s for s in self.props("/inicio")["spaces"] if s["active"])
        self.assertEqual(active["id"], self.member.spaces.get(personal=True).id)

    def test_demoted_to_reader_stops_being_assignee_of_the_pending_tasks_and_the_history_records_it(
        self,
    ):
        done = self.add_task("Comprar areia", task_list=self.obra, done=True)
        for task in [self.task, done]:
            task.assignees.add(self.member)
        self.post_json(
            f"/membros/{self.membership(self.member).id}/papel", {"role": "reader"}
        )
        self.assertEqual(list(self.member.assigned_tasks.all()), [done])
        change = self.task.changes.get()
        self.assertEqual(
            (change.author, change.description()),
            (self.owner, "tirou bia dos responsáveis"),
        )
        self.assertFalse(done.changes.exists())

    def test_assigned_to_me_shows_only_the_pending_tasks_of_the_active_space_where_the_person_is_assignee(
        self,
    ):
        done = self.add_task("Comprar areia", task_list=self.obra, done=True)
        other = self.add_task("Pintar", task_list=self.obra)
        mine_elsewhere = self.add_task("Minha em outro espaço")
        for task in [self.task, done, mine_elsewhere]:
            task.assignees.add(self.owner)
        other.assignees.add(self.member)
        self.assertEqual(self.titles("/inicio", "assignedToMe"), ["Comprar cimento"])
        self.post_json("/espacos/ativo", {"space": self.space.id})
        self.assertNotIn("assignedToMe", self.props("/inicio"))

    def test_changing_a_task_field_records_who_when_before_and_after_in_the_history(
        self,
    ):
        self.as_person(self.member)
        moment = timezone.now()
        self.post_json(
            f"/tarefas/{self.task.id}/salvar",
            {"title": "Comprar cimento e areia", "assignees": [self.member.id]},
        )
        changes = {c.field: c for c in self.task.changes.all()}
        self.assertEqual(set(changes), {"title", "assignees"})
        title = changes["title"]
        self.assertEqual(
            (title.author, title.before, title.after),
            (self.member, "Comprar cimento", "Comprar cimento e areia"),
        )
        self.assertGreaterEqual(title.created_at, moment)
        entries = self.props(f"/tarefas/{self.task.id}")["history"]
        self.assertEqual(
            {entry["what"] for entry in entries},
            {
                "mudou o título de “Comprar cimento” para “Comprar cimento e areia”",
                "pôs bia como responsável",
            },
        )
        self.assertTrue(all(entry["who"] == "bia" for entry in entries))
        self.post_json(f"/tarefas/{self.task.id}/concluir")
        self.assertEqual(self.task.changes.first().field, "status")

    def test_the_space_record_keeps_entries_exits_roles_and_invitations(self):
        invitation = self.team.invite(self.owner, Membership.Role.MEMBER)
        self.team.invite(self.owner, Membership.Role.READER).cancel(self.owner)
        guest = self.create_person("eva")
        invitation.accept(guest)
        self.membership(self.reader).change_role(Membership.Role.MEMBER, self.owner)
        self.membership(guest).leave(self.owner)
        self.membership(self.member).leave(self.member)
        events = self.props(f"/espacos/{self.team.id}/equipe")["events"]
        self.assertEqual(
            [(e["who"], e["what"]) for e in events],
            [
                ("bia", "saiu do espaço"),
                ("ana", "removeu eva do espaço"),
                ("ana", "mudou o papel de davi para Membro"),
                ("eva", "entrou como Membro por um convite"),
                ("ana", "cancelou um convite de Leitor"),
                ("ana", "gerou um convite de Leitor"),
                ("ana", "gerou um convite de Membro"),
                ("ana", "criou o espaço"),
            ],
        )

    def test_deleting_the_space_deletes_what_is_its_and_nothing_of_another_space(
        self,
    ):
        self.task.comments.create(author=self.owner, text="Some junto")
        self.team.invite(self.owner, Membership.Role.MEMBER)
        mine = self.add_task("Fica no pessoal")
        props = self.props(f"/espacos/{self.team.id}/equipe")
        self.assertEqual((props["listCount"], props["taskCount"]), (1, 1))
        self.post_json(f"/espacos/{self.team.id}/excluir")
        self.assertFalse(Space.objects.filter(pk=self.team.pk).exists())
        self.assertFalse(Task.objects.filter(pk=self.task.pk).exists())
        self.assertFalse(Comment.objects.exists())
        self.assertFalse(Invitation.objects.exists())
        self.assertTrue(Task.objects.filter(pk=mine.pk).exists())
        self.assertEqual(self.space.lists.count(), 2)

    def test_a_comment_above_2000_characters_is_refused_and_not_saved(self):
        response = self.post_json(
            f"/tarefas/{self.task.id}/comentarios", {"text": "a" * 2001}
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.session_errors(), {"comment": "Use até 2000 caracteres."})
        self.assertFalse(self.task.comments.exists())
        self.post_json(
            f"/tarefas/{self.task.id}/comentarios", {"text": f"  {'a' * 2000}  "}
        )
        self.assertEqual(len(self.task.comments.get().text), 2000)


class BoardTestCase(TeamTestCase):
    def setUp(self):
        super().setUp()
        self.todo = self.team.first_status(completes=False)
        self.doing = self.team.statuses.create(name="Fazendo", position=2)
        self.team.statuses.filter(completes=True).update(position=3)
        self.done = self.team.first_status(completes=True)
        self.areia = self.add_task("Comprar areia", task_list=self.obra)
        self.tijolo = self.add_task("Comprar tijolo", task_list=self.obra)

    def board(self, query=""):
        return self.props(f"/tarefas?visao=quadro{query}")

    def column(self, status, query=""):
        return [
            card["title"]
            for card in self.board(query)["cards"]
            if card["statusId"] == str(status.id)
        ]

    def move(self, task, status, after=None):
        return self.post_json(
            f"/tarefas/{task.id}/quadro",
            {"status": status.id, "after": after and after.id},
        )

    def move_column(self, status, after=None):
        return self.post_json(
            f"/situacoes/{status.id}/mover", {"after": after and after.id}
        )

    def status_names(self):
        return list(self.team.statuses.values_list("name", flat=True))


class BoardPermissionTests(BoardTestCase):
    def test_every_role_sees_the_board(self):
        for person in self.everyone():
            self.as_person(person)
            self.assertEqual(
                self.column(self.todo),
                ["Comprar cimento", "Comprar areia", "Comprar tijolo"],
            )

    def test_owner_and_member_move_cards_between_and_within_columns_and_the_reader_does_not(
        self,
    ):
        for person, allowed in self.by_role(True, True, False):
            self.as_person(person)
            self.assert_status(self.move(self.tijolo, self.todo), allowed)
            self.assert_status(self.move(self.areia, self.doing), allowed)
            self.assertEqual(
                self.column(self.todo),
                ["Comprar tijolo", "Comprar cimento"]
                if allowed
                else ["Comprar cimento", "Comprar areia", "Comprar tijolo"],
            )
            self.assertEqual(
                self.column(self.doing), ["Comprar areia"] if allowed else []
            )
            for position, task in enumerate([self.task, self.areia, self.tijolo], 1):
                Task.objects.filter(pk=task.pk).update(
                    status=self.todo, board_position=position
                )

    def test_only_the_owner_moves_columns(self):
        for person, allowed in self.by_role(True, False, False):
            self.as_person(person)
            self.assertEqual(self.board()["canMoveColumns"], allowed)
            self.assert_status(self.move_column(self.done), allowed)
            self.assertEqual(
                self.status_names(),
                ["Feito", "A fazer", "Fazendo"]
                if allowed
                else ["A fazer", "Fazendo", "Feito"],
            )
            self.done.place_after(self.doing)


class BoardRuleTests(BoardTestCase):
    def test_moving_to_a_column_gives_the_task_exactly_that_status(self):
        self.move(self.areia, self.doing)
        self.areia.refresh_from_db()
        self.assertEqual(self.areia.status, self.doing)

    def test_moving_to_a_completing_column_completes_the_task_and_to_a_non_completing_one_reopens_it(
        self,
    ):
        self.move(self.areia, self.done)
        self.areia.refresh_from_db()
        self.assertTrue(self.areia.done)
        self.move(self.areia, self.doing)
        self.areia.refresh_from_db()
        self.assertFalse(self.areia.done)

    def test_moving_between_columns_records_the_status_change_in_the_history(self):
        self.move(self.areia, self.doing)
        change = self.areia.changes.get()
        self.assertEqual(
            (change.author, change.field, change.before, change.after),
            (self.owner, "status", "A fazer", "Fazendo"),
        )

    def test_moving_within_the_column_records_nothing_in_the_history(self):
        self.move(self.tijolo, self.todo)
        self.assertEqual(self.column(self.todo)[0], "Comprar tijolo")
        self.assertFalse(self.tijolo.changes.exists())

    def test_the_order_in_the_column_is_the_one_left_after_reloading_and_the_same_for_another_person(
        self,
    ):
        self.move(self.tijolo, self.todo)
        self.move(self.task, self.todo, after=self.areia)
        order = ["Comprar tijolo", "Comprar areia", "Comprar cimento"]
        self.assertEqual(self.column(self.todo), order)
        self.as_person(self.member)
        self.assertEqual(self.column(self.todo), order)

    def test_with_a_filter_on_the_moved_card_goes_right_after_the_one_shown_above_it_and_the_hidden_ones_keep_their_places(
        self,
    ):
        prego = self.add_task("Comprar prego", task_list=self.obra)
        brita = self.add_task("Pedir brita", task_list=self.obra)
        cal = self.add_task("Pedir cal", task_list=self.obra)
        self.move(brita, self.todo, after=self.task)
        self.move(cal, self.todo, after=self.areia)
        self.assertEqual(
            self.column(self.todo),
            [
                "Comprar cimento",
                "Pedir brita",
                "Comprar areia",
                "Pedir cal",
                "Comprar tijolo",
                "Comprar prego",
            ],
        )
        self.assertEqual(
            self.column(self.todo, "&busca=comprar"),
            ["Comprar cimento", "Comprar areia", "Comprar tijolo", "Comprar prego"],
        )
        self.move(prego, self.todo, after=self.task)
        self.assertEqual(
            self.column(self.todo),
            [
                "Comprar cimento",
                "Comprar prego",
                "Pedir brita",
                "Comprar areia",
                "Pedir cal",
                "Comprar tijolo",
            ],
        )

    def test_a_new_task_enters_at_the_end_of_the_column(self):
        self.move(self.tijolo, self.todo)
        self.post_json("/tarefas/criar", {"title": "Comprar telha"})
        self.assertEqual(
            self.column(self.todo),
            ["Comprar tijolo", "Comprar cimento", "Comprar areia", "Comprar telha"],
        )

    def test_a_task_completed_outside_the_board_goes_to_the_end_of_the_completing_column(
        self,
    ):
        self.move(self.areia, self.done)
        self.post_json(f"/tarefas/{self.task.id}/concluir")
        self.post_json("/tarefas/concluir", {"ids": [self.tijolo.id]})
        self.assertEqual(
            self.column(self.done),
            ["Comprar areia", "Comprar cimento", "Comprar tijolo"],
        )

    def test_the_completing_column_shows_only_the_tasks_completed_in_the_last_14_days(
        self,
    ):
        self.move(self.areia, self.done)
        self.move(self.tijolo, self.done)
        Task.objects.filter(pk=self.tijolo.pk).update(
            completed_at=timezone.now() - timedelta(days=14, minutes=1)
        )
        Task.objects.filter(pk=self.areia.pk).update(
            completed_at=timezone.now() - timedelta(days=13, hours=23)
        )
        self.assertEqual(self.column(self.done), ["Comprar areia"])
        self.assertIn("Comprar tijolo", self.titles("/tarefas?situacao=concluidas"))

    def test_reopening_the_task_erases_the_completion_date(self):
        self.post_json(f"/tarefas/{self.task.id}/concluir")
        self.task.refresh_from_db()
        self.assertIsNotNone(self.task.completed_at)
        self.post_json(f"/tarefas/{self.task.id}/reabrir")
        self.task.refresh_from_db()
        self.assertIsNone(self.task.completed_at)

    def test_the_tasks_already_completed_get_the_date_of_the_last_status_change_in_the_history_or_the_migration_moment(
        self,
    ):
        changed = self.add_task("Comprar cal", task_list=self.obra, done=True)
        never_changed = self.add_task("Comprar brita", task_list=self.obra, done=True)
        for days_ago in (30, 20):
            changed.changes.create(
                author=self.owner,
                field="status",
                before="A fazer",
                after="Feito",
                created_at=timezone.now() - timedelta(days=days_ago),
            )
        Task.objects.filter(pk__in=[changed.pk, never_changed.pk]).update(
            completed_at=None
        )
        moment = timezone.now()
        board_migration.place_existing_tasks(django_apps, None)
        changed.refresh_from_db()
        never_changed.refresh_from_db()
        self.assertEqual(changed.completed_at, changed.changes.first().created_at)
        self.assertGreaterEqual(never_changed.completed_at, moment)

    def test_marking_a_status_as_completing_puts_its_tasks_in_the_completing_column_and_unmarking_erases_the_date(
        self,
    ):
        self.move(self.areia, self.doing)

        def save_doing(completes):
            self.post_json(
                f"/situacoes/{self.doing.id}/salvar",
                {"name": "Fazendo", "completes": completes, "after": self.todo.id},
            )

        save_doing(True)
        self.assertEqual(self.column(self.doing), ["Comprar areia"])
        save_doing(False)
        self.areia.refresh_from_db()
        self.assertIsNone(self.areia.completed_at)

    def test_moving_the_column_changes_the_order_of_the_statuses_in_the_parameters(
        self,
    ):
        self.move_column(self.done, after=self.todo)
        statuses = self.props(f"/espacos/{self.team.id}/parametros/situacoes")
        self.assertEqual(
            [s["name"] for s in statuses["statuses"]], ["A fazer", "Feito", "Fazendo"]
        )
        self.assertEqual(
            [c["title"] for c in self.board()["columns"]],
            ["A fazer", "Feito", "Fazendo"],
        )

    def test_the_board_filters_work_as_in_the_table_and_ignore_the_status_filter(
        self,
    ):
        self.areia.priority = Task.Priority.HIGH
        self.areia.save()
        self.move(self.tijolo, self.done)
        self.assertEqual(self.column(self.todo, "&prioridade=alta"), ["Comprar areia"])
        self.assertEqual(self.column(self.todo, "&busca=tijolo"), [])
        self.assertEqual(
            self.column(self.done, "&busca=tijolo&situacao=" + str(self.todo.id)),
            ["Comprar tijolo"],
        )

    def test_the_board_shows_no_task_from_another_space(self):
        self.add_task("Fica no pessoal")
        titles = [card["title"] for card in self.board()["cards"]]
        self.assertNotIn("Fica no pessoal", titles)
        self.assertEqual(len(titles), 3)

    def test_a_refused_move_leaves_the_card_and_the_column_in_place(self):
        other = self.create_person("eva").spaces.get().statuses.first()
        self.move(self.areia, other)
        self.assertEqual(self.session_errors(), {"board": "A tarefa não foi movida."})
        self.move(self.areia, self.todo, after=self.areia)
        self.move_column(self.done, after=other)
        self.assertEqual(self.session_errors(), {"board": "A coluna não foi movida."})
        self.assertEqual(
            self.column(self.todo),
            ["Comprar cimento", "Comprar areia", "Comprar tijolo"],
        )
        self.assertEqual(self.status_names(), ["A fazer", "Fazendo", "Feito"])


class EntryTestCase(TeamTestCase):
    def setUp(self):
        super().setUp()
        self.trabalho = self.team.lists.create(name="Trabalho")
        self.casa_nova = self.team.lists.create(name="Casa Nova")
        self.today = timezone.localdate()

    def enter(self, text, last_list=None):
        return self.client.post(
            "/central/criar",
            {"text": text, "list": last_list and last_list.id},
            content_type="application/json",
            headers={"Referer": "http://testserver/central"},
        )

    def created(self, text, last_list=None):
        response = self.enter(text, last_list)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.session_errors(), {})
        return Task.objects.latest("id")

    def assert_refused(self, text, reason):
        before = Task.objects.count()
        self.assertEqual(self.enter(text).status_code, 302)
        self.assertEqual(self.session_errors(), {"entry": reason})
        self.assertEqual(Task.objects.count(), before)

    def read(self, text, today, space=None):
        return read_entry(text, space or self.team, today)


class EntryPermissionTests(EntryTestCase):
    def test_owner_and_member_see_the_central_and_the_reader_does_not(self):
        for person, allowed in self.by_role(True, True, False):
            self.as_person(person)
            code = self.client.get("/central").status_code
            self.assertEqual(code, 200 if allowed else 403, person.username)

    def test_owner_and_member_create_tasks_through_the_central_and_the_reader_does_not(
        self,
    ):
        for person, allowed in self.by_role(True, True, False):
            self.as_person(person)
            title = f"Tarefa de {person.username}"
            self.assert_status(self.enter(title), allowed, person.username)
            self.assertEqual(Task.objects.filter(title=title).exists(), allowed)


class EntryRuleTests(EntryTestCase):
    def test_a_full_sentence_gives_title_due_date_time_priority_and_list(self):
        task = self.created("Revisar contrato amanhã 14h !alta #trabalho")
        self.assertEqual(
            (
                task.title,
                task.due_date,
                task.due_time,
                task.priority,
                task.task_list,
            ),
            (
                "Revisar contrato",
                self.today + timedelta(days=1),
                time(14, 0),
                Task.Priority.HIGH,
                self.trabalho,
            ),
        )

    def test_media_with_and_without_accent_give_the_same_priority(self):
        for text in ["Ligar !media", "Ligar !média"]:
            self.assertEqual(self.created(text).priority, Task.Priority.MEDIUM)

    def test_the_list_marker_ignores_spaces_hyphens_case_and_accents(self):
        for text in ["Pintar #casa-nova", "Pintar #casanova"]:
            self.assertEqual(self.created(text).task_list, self.casa_nova)

    def test_a_list_marker_that_finds_two_lists_blocks_the_creation(self):
        self.team.lists.create(name="casa-nova")
        self.assert_refused(
            "Pintar #casanova",
            "Há duas listas casanova. Renomeie uma em Parâmetros.",
        )

    def test_a_list_marker_without_a_list_of_that_name_blocks_the_creation(self):
        self.assert_refused("Pintar #garagem", "Não há lista garagem neste espaço.")

    def test_a_weekday_on_that_same_weekday_is_the_one_of_next_week(self):
        friday = date(2026, 12, 18)
        for text, due in [
            ("Pagar sexta", date(2026, 12, 25)),
            ("Pagar sexta-feira", date(2026, 12, 25)),
            ("Pagar sábado", date(2026, 12, 19)),
        ]:
            self.assertEqual(self.read(text, friday)["due_date"], due, text)

    def test_a_day_and_month_already_passed_this_year_is_of_next_year(self):
        after_christmas = date(2026, 12, 26)
        self.assertEqual(
            self.read("Pagar 25/12", after_christmas)["due_date"], date(2027, 12, 25)
        )
        self.assertEqual(
            self.read("Pagar 26/12", after_christmas)["due_date"], date(2026, 12, 26)
        )

    def test_a_time_without_a_date_is_due_today(self):
        task = self.created("Ligar 14h")
        self.assertEqual((task.due_date, task.due_time), (self.today, time(14, 0)))

    def test_two_dates_block_the_creation(self):
        self.assert_refused("Pagar amanhã sexta", "Deixe só uma data.")

    def test_a_date_that_does_not_exist_blocks_the_creation(self):
        self.assert_refused("Pagar 31/02", "Confira a data 31/02.")

    def test_several_assignee_markers_give_all_of_them_as_assignees(self):
        task = self.created("Medir a sala @ana @bia")
        self.assertEqual(set(task.assignees.all()), {self.owner, self.member})

    def test_an_assignee_marker_for_who_cannot_be_assignee_blocks_the_creation(
        self,
    ):
        self.assert_refused(
            "Medir a sala @davi", "davi não pode ser responsável neste espaço."
        )

    def test_in_the_personal_space_the_assignee_marker_stays_in_the_title(self):
        personal = self.owner.spaces.get(personal=True)
        Preferences.objects.filter(user=self.owner).update(active_space=personal)
        task = self.created("Ligar para @ana")
        self.assertEqual(
            (task.title, task.task_list.space), ("Ligar para @ana", personal)
        )

    def test_a_text_with_only_markers_is_refused(self):
        self.assert_refused(
            "amanhã 14h !alta #trabalho", "Escreva o que é a tarefa."
        )

    def test_without_a_list_marker_the_task_goes_to_the_last_list_used_in_the_visit_and_the_first_to_the_first_list_in_alphabetical_order(
        self,
    ):
        self.assertEqual(self.created("Lavar").task_list, self.casa_nova)
        second = self.created("Passar", self.trabalho)
        self.assertEqual(second.task_list, self.trabalho)

    def test_the_task_is_born_in_the_first_status_that_does_not_complete(self):
        self.team.statuses.filter(completes=True).update(position=0)
        self.team.statuses.create(name="Esperando", position=5, completes=False)
        self.assertEqual(self.created("Ligar").status.name, "A fazer")

    def test_the_central_does_not_create_a_task_where_the_person_cannot_create_even_calling_the_server(
        self,
    ):
        self.as_person(self.reader)
        self.assertEqual(self.enter("Ligar #trabalho").status_code, 403)
        outsider = self.create_person("eva")
        self.as_person(outsider)
        self.enter("Ligar", self.trabalho)
        self.assertFalse(self.team.lists.filter(tasks__title="Ligar").exists())

    def test_the_central_does_not_create_a_task_in_another_space_than_the_active_one(
        self,
    ):
        self.assert_refused("Varrer #casa", "Não há lista casa neste espaço.")
        task = self.created("Varrer", self.casa)
        self.assertEqual(task.task_list.space, self.team)
