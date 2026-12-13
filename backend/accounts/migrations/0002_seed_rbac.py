from django.db import migrations

ROLE_DATA = [
    ("participant", "Ishtirokchi", "Tadbirlarni ko'radi, ro'yxatdan o'tadi va QR chiptasini oladi."),
    ("organizer", "Tashkilotchi", "O'z tadbirlarini yaratadi va faqat o'z tadbiri ishtirokchilarini ko'radi."),
    ("volunteer", "Ko'ngilli", "Faqat QR chipta check-in amalini bajaradi."),
    ("admin", "Administrator", "Tizim administratori: rollar, bloklash va audit."),
]

PERMISSION_DATA = [
    ("event.read", "Tadbirlarni ko'rish", "event", "read"),
    ("event.create", "Tadbir yaratish", "event", "create"),
    ("event.update", "Tadbirni tahrirlash", "event", "update"),
    ("event.delete", "Tadbirni o'chirish", "event", "delete"),
    ("registration.create", "Tadbirga ro'yxatdan o'tish", "registration", "create"),
    ("registration.read.own", "O'z chiptalarini ko'rish", "registration", "read_own"),
    ("registration.cancel.own", "O'z ro'yxatini bekor qilish", "registration", "cancel_own"),
    ("registration.read.event", "Tadbir ishtirokchilarini ko'rish", "registration", "read_event"),
    ("checkin.perform", "QR chiptani check-in qilish", "checkin", "perform"),
    ("admin.users.manage", "Foydalanuvchi va rollarni boshqarish", "admin", "users"),
    ("admin.audit.read", "Audit jurnalini ko'rish", "admin", "audit"),
]

ROLE_PERMISSIONS = {
    "participant": [
        "event.read",
        "registration.create",
        "registration.read.own",
        "registration.cancel.own",
    ],
    "organizer": [
        "event.read",
        "event.create",
        "event.update",
        "event.delete",
        "registration.read.event",
    ],
    "volunteer": ["event.read", "checkin.perform"],
    "admin": [row[0] for row in PERMISSION_DATA],
}


def seed(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    RolePermission = apps.get_model("accounts", "RolePermission")
    for code, name, description in ROLE_DATA:
        Role.objects.update_or_create(
            code=code, defaults={"name": name, "description": description}
        )
    for code, name, resource, action in PERMISSION_DATA:
        RolePermission.objects.update_or_create(
            code=code,
            defaults={"name": name, "resource": resource, "action": action},
        )
    for role_code, permission_codes in ROLE_PERMISSIONS.items():
        role = Role.objects.get(code=role_code)
        permissions = RolePermission.objects.filter(code__in=permission_codes)
        role.permissions.set(permissions)


def unseed(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    RolePermission = apps.get_model("accounts", "RolePermission")
    Role.objects.filter(code__in=ROLE_PERMISSIONS.keys()).delete()
    RolePermission.objects.filter(code__in=[row[0] for row in PERMISSION_DATA]).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(seed, unseed),
    ]
