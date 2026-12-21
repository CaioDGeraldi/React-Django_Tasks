from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("tasks", "0001_initial"),
    ]

    operations = [
        migrations.AlterModelOptions(
            name="task",
            options={
                "ordering": [
                    models.OrderBy(models.F("due_date"), nulls_last=True),
                    models.OrderBy(models.F("due_time"), nulls_first=True),
                    "-id",
                ]
            },
        ),
        migrations.AddField(
            model_name="preferences",
            name="shortcuts",
            field=models.JSONField(blank=True, default=list),
        ),
    ]
