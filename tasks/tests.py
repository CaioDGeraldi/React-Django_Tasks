from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase
from django.utils import timezone

from .models import Membership, Space, Status, Task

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

    def test_whoever_is_not_the_space_owner_does_not_open_or_change_the_parameters(
        self,
    ):
        team = Space.objects.create(name="Equipe")
        Membership.objects.create(
            space=team, user=self.create_person("dono"), role=Membership.Role.OWNER
        )
        team.statuses.create(name="A fazer", position=1)
        done = team.statuses.create(name="Feito", position=2, completes=True)
        shared = team.lists.create(name="Compartilhada")
        team.invite(self.user)

        for url in [
            f"/espacos/{team.id}/parametros",
            f"/espacos/{team.id}/parametros/situacoes",
            f"/espacos/{team.id}/parametros/listas",
            f"/espacos/{team.id}/parametros/campos",
            f"/situacoes/{done.id}",
            f"/listas/{shared.id}",
        ]:
            self.assertEqual(self.client.get(url).status_code, 403, url)
        posts = [
            (f"/espacos/{team.id}/parametros/situacoes/criar", {"name": "Nova"}),
            (f"/espacos/{team.id}/parametros/listas/criar", {"name": "Nova"}),
            (f"/espacos/{team.id}/parametros/campos/salvar", {}),
            (f"/situacoes/{done.id}/salvar", {"name": "Mudou"}),
            (f"/situacoes/{done.id}/excluir", {}),
            (f"/listas/{shared.id}/salvar", {"name": "Mudou"}),
            (f"/listas/{shared.id}/excluir", {}),
        ]
        for url, data in posts:
            self.assertEqual(self.client.post(url, data).status_code, 403, url)
        team.refresh_from_db()
        self.assertEqual(
            list(team.statuses.values_list("name", flat=True)), ["A fazer", "Feito"]
        )
        self.assertEqual(
            list(team.lists.values_list("name", flat=True)), ["Compartilhada"]
        )
        self.assertTrue(team.location_enabled)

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

    def test_the_personal_space_refuses_invitations(self):
        guest = self.create_person("convidado")
        with self.assertRaises(ValidationError):
            self.space.invite(guest)
        self.assertEqual(self.space.memberships.count(), 1)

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
