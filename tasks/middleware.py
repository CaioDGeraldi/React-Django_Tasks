from django.utils import timezone
from inertia import share

from .views import preferences_of


def share_app_props(get_response):
    def middleware(request):
        errors = (
            request.session.pop("errors", {}) if hasattr(request, "session") else {}
        )
        share(request, errors=errors, today=timezone.localdate().isoformat())
        if request.user.is_authenticated:
            share(
                request,
                user=lambda: {"name": request.user.get_username()},
                spaces=lambda: spaces_menu(request.user),
                preferences=lambda: preferences_props(request.user),
            )
        return get_response(request)

    return middleware


def spaces_menu(user):
    return [
        {
            "id": space.id,
            "name": space.name,
            "isOwner": space.is_owner(user),
            "lists": [
                {"id": task_list.id, "name": task_list.name, "color": task_list.color}
                for task_list in space.lists.all()
            ],
        }
        for space in user.spaces.prefetch_related("lists")
    ]


def preferences_props(user):
    preferences = preferences_of(user)
    return {
        "theme": preferences.theme,
        "textSize": preferences.text_size,
        "colorVision": preferences.color_vision,
        "guidanceMode": preferences.guidance_mode,
        "completions": preferences.completions,
        "menuCollapsed": preferences.menu_collapsed,
    }
