from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0003_email_verification"),
    ]

    operations = [
        migrations.AlterField(
            model_name="loginattempt",
            name="outcome",
            field=models.CharField(db_index=True, max_length=64),
        ),
    ]
