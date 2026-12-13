from django.core.management.base import BaseCommand

from audit.services import verify_chain


class Command(BaseCommand):
    help = "Audit jurnalining hash-zanjirini tekshiradi."

    def handle(self, *args, **options):
        valid, message = verify_chain()
        if valid:
            self.stdout.write(self.style.SUCCESS(message))
        else:
            self.stderr.write(self.style.ERROR(message))
            raise SystemExit(1)
