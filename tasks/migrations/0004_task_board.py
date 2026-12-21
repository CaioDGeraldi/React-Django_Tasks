from django.db import migrations, models
from django.utils import timezone


def place_existing_tasks(apps, schema_editor):
    Task = apps.get_model("tasks", "Task")
    TaskChange = apps.get_model("tasks", "TaskChange")
    Status = apps.get_model("tasks", "Status")
    migrated_at = timezone.now()
    for status in Status.objects.all():
        tasks = Task.objects.filter(status=status).order_by(
            models.F("due_date").asc(nulls_last=True),
            models.F("due_time").asc(nulls_first=True),
            "-id",
        )
        for position, task in enumerate(tasks, start=1):
            task.board_position = position
            if status.completes:
                last_change = (
                    TaskChange.objects.filter(task=task, field="status")
                    .order_by("-created_at", "-id")
                    .first()
                )
                task.completed_at = (
                    last_change.created_at if last_change else migrated_at
                )
            task.save(update_fields=["board_position", "completed_at"])


class Migration(migrations.Migration):
    dependencies = [
        ("tasks", "0003_team_spaces"),
    ]

    operations = [
        migrations.AddField(
            model_name="task",
            name="board_position",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="task",
            name="completed_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(place_existing_tasks, migrations.RunPython.noop),
    ]
