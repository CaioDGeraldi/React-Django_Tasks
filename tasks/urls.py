from django.urls import path

from . import views

urlpatterns = [
    path("", views.root, name="root"),
    path("entrar", views.login_view, name="login"),
    path("criar-conta", views.register_view, name="register"),
    path("sair", views.logout_view, name="logout"),
    path("inicio", views.home_view, name="home"),
    path("aparencia", views.appearance_view, name="appearance"),
    path("preferencias", views.update_preferences, name="update_preferences"),
    path("tarefas", views.tasks_view, name="tasks"),
    path("tarefas/criar", views.create_task, name="create_task"),
    path("tarefas/concluir", views.complete_tasks, name="complete_tasks"),
    path("tarefas/mover", views.move_tasks, name="move_tasks"),
    path("tarefas/<int:task_id>", views.task_view, name="task"),
    path("tarefas/<int:task_id>/salvar", views.update_task, name="update_task"),
    path(
        "tarefas/<int:task_id>/concluir",
        views.complete_task,
        {"done": True},
        name="complete_task",
    ),
    path(
        "tarefas/<int:task_id>/reabrir",
        views.complete_task,
        {"done": False},
        name="reopen_task",
    ),
    path("tarefas/<int:task_id>/excluir", views.delete_task, name="delete_task"),
    path("tarefas/<int:task_id>/etapas", views.create_step, name="create_step"),
    path("etapas/<int:step_id>/salvar", views.update_step, name="update_step"),
    path("etapas/<int:step_id>/concluir", views.toggle_step, name="toggle_step"),
    path("etapas/<int:step_id>/excluir", views.delete_step, name="delete_step"),
    path("espacos/<int:space_id>/parametros", views.parameters_view, name="parameters"),
    path(
        "espacos/<int:space_id>/parametros/situacoes",
        views.statuses_view,
        name="statuses",
    ),
    path(
        "espacos/<int:space_id>/parametros/situacoes/criar",
        views.create_status,
        name="create_status",
    ),
    path("espacos/<int:space_id>/parametros/listas", views.lists_view, name="lists"),
    path(
        "espacos/<int:space_id>/parametros/listas/criar",
        views.create_list,
        name="create_list",
    ),
    path("espacos/<int:space_id>/parametros/campos", views.fields_view, name="fields"),
    path(
        "espacos/<int:space_id>/parametros/campos/salvar",
        views.update_fields,
        name="update_fields",
    ),
    path("situacoes/<int:status_id>", views.status_view, name="status"),
    path("situacoes/<int:status_id>/salvar", views.update_status, name="update_status"),
    path(
        "situacoes/<int:status_id>/excluir", views.delete_status, name="delete_status"
    ),
    path("listas/<int:list_id>", views.list_view, name="list"),
    path("listas/<int:list_id>/salvar", views.update_list, name="update_list"),
    path("listas/<int:list_id>/excluir", views.delete_list, name="delete_list"),
]
