ROLE_PARTICIPANT = "participant"
ROLE_ORGANIZER = "organizer"
ROLE_VOLUNTEER = "volunteer"
ROLE_ADMIN = "admin"

ALL_ROLES = (ROLE_PARTICIPANT, ROLE_ORGANIZER, ROLE_VOLUNTEER, ROLE_ADMIN)

PERMISSION_DEFINITIONS = [
    ("event.read", "Tadbirlarni ko'rish", "event", "read"),
    ("event.create", "Tadbir yaratish", "event", "create"),
    ("event.update", "Tadbirni tahrirlash", "event", "update"),
    ("event.delete", "Tadbirni o'chirish", "event", "delete"),
    ("registration.create", "Tadbirga ro'yxatdan o'tish", "registration", "create"),
    ("registration.read.own", "O'z chiptalarini ko'rish", "registration", "read_own"),
    ("registration.cancel.own", "O'z ro'yxatini bekor qilish", "registration", "cancel_own"),
    (
        "registration.read.event",
        "Tadbir ishtirokchilarini ko'rish",
        "registration",
        "read_event",
    ),
    ("checkin.perform", "QR chiptani check-in qilish", "checkin", "perform"),
    ("admin.users.manage", "Foydalanuvchi va rollarni boshqarish", "admin", "users"),
    ("admin.audit.read", "Audit jurnalini ko'rish", "admin", "audit"),
]

ROLE_PERMISSIONS = {
    ROLE_PARTICIPANT: [
        "event.read",
        "registration.create",
        "registration.read.own",
        "registration.cancel.own",
    ],
    ROLE_ORGANIZER: [
        "event.read",
        "event.create",
        "event.update",
        "event.delete",
        "registration.read.event",
    ],
    ROLE_VOLUNTEER: [
        "event.read",
        "checkin.perform",
    ],
    ROLE_ADMIN: [code for code, *_ in PERMISSION_DEFINITIONS],
}

ROLE_NAMES = {
    ROLE_PARTICIPANT: "Ishtirokchi",
    ROLE_ORGANIZER: "Tashkilotchi",
    ROLE_VOLUNTEER: "Ko'ngilli",
    ROLE_ADMIN: "Administrator",
}

ROLE_DESCRIPTIONS = {
    ROLE_PARTICIPANT: "Tadbirlarni ko'radi, ro'yxatdan o'tadi va QR chiptasini oladi.",
    ROLE_ORGANIZER: "O'z tadbirlarini yaratadi va faqat o'z tadbiri ishtirokchilarini ko'radi.",
    ROLE_VOLUNTEER: "Faqat QR chipta check-in amalini bajaradi.",
    ROLE_ADMIN: "Tizim administratori: rollar, bloklash va audit.",
}
