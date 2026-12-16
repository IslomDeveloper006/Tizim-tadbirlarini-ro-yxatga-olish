from __future__ import annotations

import os
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from accounts.constants import (
    ROLE_ADMIN,
    ROLE_ORGANIZER,
    ROLE_PARTICIPANT,
    ROLE_VOLUNTEER,
)
from accounts.models import Role, User
from events.models import Event, EventStatus, Registration


class Command(BaseCommand):
    help = "Demo foydalanuvchilar, rollar va tadbirlarni yaratadi."

    @transaction.atomic
    def handle(self, *args, **options):
        password = os.getenv("DEMO_PASSWORD", "Ax-2402")
        roles = {role.code: role for role in Role.objects.all()}
        missing = {
            ROLE_PARTICIPANT,
            ROLE_ORGANIZER,
            ROLE_VOLUNTEER,
            ROLE_ADMIN,
        } - set(roles)
        if missing:
            self.stderr.write(
                self.style.ERROR(
                    f"Rollar topilmadi: {sorted(missing)}. `python manage.py migrate` ni bajaring."
                )
            )
            return

        def upsert(email, full_name, role_codes, is_staff=False):
            user, created = User.objects.get_or_create(
                email=email,
                defaults={"full_name": full_name, "is_staff": is_staff},
            )
            changed = False
            if user.full_name != full_name:
                user.full_name = full_name
                changed = True
            if user.is_staff != is_staff:
                user.is_staff = is_staff
                changed = True
            if created or not user.has_usable_password():
                user.set_password(password)
                changed = True
            if not user.email_verified_at:
                user.email_verified_at = timezone.now()
                changed = True
            if changed:
                user.save()
            user.roles.set([roles[code] for code in role_codes])
            return user

        admin = upsert(
            "admin@eventpass.uz",
            "Aziza Administrator",
            [ROLE_ADMIN],
            is_staff=True,
        )
        organizer = upsert(
            "islom@gmail.com",
            "Islom (Tashkilotchi)",
            [ROLE_ORGANIZER],
        )
        organizer2 = upsert(
            "organizer2@eventpass.uz",
            "Ikkinchi Tashkilotchi",
            [ROLE_ORGANIZER],
        )
        volunteer = upsert(
            "elbek@gmail.com",
            "Elbek (Ko'ngilli)",
            [ROLE_VOLUNTEER],
        )
        participant = upsert(
            "shahzod@gmail.com",
            "Shahzod (Ishtirokchi)",
            [ROLE_PARTICIPANT],
        )
        participant2 = upsert(
            "participant2@eventpass.uz",
            "Ishtirokchi Dilnoza",
            [ROLE_PARTICIPANT],
        )

        now = timezone.now()
        event, _ = Event.objects.get_or_create(
            organizer=organizer,
            title="Yoshlar innovatsiya forumi",
            defaults={
                "description": "Startap g'oyalar, mentorlik va networking sessiyalari.",
                "venue": "Toshkent, IT Park",
                "starts_at": now + timedelta(days=7, hours=2),
                "ends_at": now + timedelta(days=7, hours=8),
                "status": EventStatus.PUBLISHED,
                "capacity": 120,
            },
        )
        event2, _ = Event.objects.get_or_create(
            organizer=organizer2,
            title="Kibersport kubogi finali",
            defaults={
                "description": "Universitetlar o'rtasidagi final o'yinlari.",
                "venue": "Toshkent, Sport saroyi",
                "starts_at": now + timedelta(days=14, hours=3),
                "ends_at": now + timedelta(days=14, hours=10),
                "status": EventStatus.PUBLISHED,
                "capacity": 250,
            },
        )
        Event.objects.get_or_create(
            organizer=organizer,
            title="Ichki qoralama: volontyorlar brifingi",
            defaults={
                "description": "Faqat tashkilotchi ko'radigan qoralama.",
                "venue": "Ofis 3-qavat",
                "starts_at": now + timedelta(days=3, hours=1),
                "ends_at": now + timedelta(days=3, hours=3),
                "status": EventStatus.DRAFT,
                "capacity": 20,
            },
        )
        registration, _ = Registration.objects.get_or_create(
            event=event,
            participant=participant,
            defaults={"status": Registration.Status.REGISTERED},
        )
        Registration.objects.get_or_create(
            event=event,
            participant=participant2,
            defaults={"status": Registration.Status.REGISTERED},
        )

        self.stdout.write(self.style.SUCCESS("Demo ma'lumotlar tayyor."))
        self.stdout.write("")
        self.stdout.write("  Admin:        admin@eventpass.uz")
        self.stdout.write("  Tashkilotchi: islom@gmail.com")
        self.stdout.write("  2-tashkilotchi: organizer2@eventpass.uz")
        self.stdout.write("  Ko'ngilli:    elbek@gmail.com")
        self.stdout.write("  Ishtirokchi:  shahzod@gmail.com")
        self.stdout.write("  Parol:        " + password)
        self.stdout.write("")
        self.stdout.write(f"  Demo chipta tokeni: {registration.ticket_token}")
        self.stdout.write(
            "  Eslatma: DEMO_PASSWORD env o'zgaruvchisi orqali parolni almashtirish mumkin."
        )
