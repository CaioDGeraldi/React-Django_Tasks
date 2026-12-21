from django.utils import timezone
from inertia import share

from .views import active_space, preferences_of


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
    active = active_space(user)
    return [
        {
            "id": space.id,
            "name": space.name,
            "role": space.role_of(user),
            "personal": space.personal,
            "active": space == active,
        }
        for space in user.spaces.order_by("-personal", "name", "id")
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
        "shortcuts": preferences.shortcuts,
    }
