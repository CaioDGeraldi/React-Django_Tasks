from django.urls import path

from . import views

urlpatterns = [
    path("", views.home, name="home"),
    path("entrar", views.login_view, name="login"),
    path("criar-conta", views.register_view, name="register"),
    path("sair", views.logout_view, name="logout"),
    path("hoje", views.today_view, name="today"),
    path("importante", views.important_view, name="important"),
    path("planejado", views.planned_view, name="planned"),
    path("todas", views.all_view, name="all"),
    path("calendario", views.calendar_view, name="calendar"),
    path("aparencia", views.appearance_view, name="appearance"),
    path("preferencias", views.update_preferences, name="update_preferences"),
    path("espacos/<int:space_id>/listas", views.lists_view, name="lists"),
    path("espacos/<int:space_id>/listas/criar", views.create_list, name="create_list"),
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
    path("espacos/<int:space_id>/parametros/campos", views.fields_view, name="fields"),
    path(
        "espacos/<int:space_id>/parametros/campos/salvar",
        views.update_fields,
        name="update_fields",
    ),
    path("situacoes/<int:status_id>/salvar", views.update_status, name="update_status"),
    path("situacoes/<int:status_id>/mover", views.move_status, name="move_status"),
    path(
        "situacoes/<int:status_id>/excluir", views.delete_status, name="delete_status"
    ),
    path("listas/<int:list_id>", views.list_view, name="list"),
    path("listas/<int:list_id>/salvar", views.update_list, name="update_list"),
    path("listas/<int:list_id>/excluir", views.delete_list, name="delete_list"),
    path("listas/<int:list_id>/tarefas", views.create_task, name="create_task"),
    path("tarefas/<int:task_id>/salvar", views.update_task, name="update_task"),
    path("tarefas/<int:task_id>/concluir", views.toggle_task, name="toggle_task"),
    path("tarefas/<int:task_id>/excluir", views.delete_task, name="delete_task"),
    path("tarefas/<int:task_id>/etapas", views.create_step, name="create_step"),
    path("etapas/<int:step_id>/concluir", views.toggle_step, name="toggle_step"),
    path("etapas/<int:step_id>/excluir", views.delete_step, name="delete_step"),
]
