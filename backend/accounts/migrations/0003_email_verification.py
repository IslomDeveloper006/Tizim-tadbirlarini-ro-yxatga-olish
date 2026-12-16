from django.db import migrations, models
import django.db.models.deletion
import django.utils.timezone


def mark_existing_verified(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    # Existing accounts were created before email-verification rollout; mark them verified
    # so admins/demo users are not locked out. New registrations will require verification.
    User.objects.filter(email_verified_at__isnull=True).update(email_verified_at=django.utils.timezone.now())


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0002_seed_rbac"),
    ]

    operations = [
        migrations.CreateModel(
            name="EmailVerificationToken",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("token_hash", models.CharField(max_length=64, unique=True)),
                ("requested_ip", models.GenericIPAddressField(blank=True, null=True)),
                ("created_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("expires_at", models.DateTimeField()),
                ("used_at", models.DateTimeField(blank=True, null=True)),
                ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="email_verifications", to="accounts.user")),
            ],
            options={
                "ordering": ["-created_at"],
                "indexes": [models.Index(fields=["expires_at", "used_at"], name="accounts_em_expires_105e21_idx")],
            },
        ),
        migrations.RunPython(mark_existing_verified, migrations.RunPython.noop),
    ]
