"""Test settings.

The assignment requires PostgreSQL in production.  The automated test suite is
deliberately database-agnostic and runs on in-memory SQLite so it can execute in
a clean CI container without a PostgreSQL daemon.  All production migrations
and settings target PostgreSQL (psycopg 3).
"""

from config.settings import *  # noqa: F403

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": ":memory:",
    }
}

PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
]

EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False
SECURE_SSL_REDIRECT = False
ALLOW_TEST_CLOCK = True
LOGIN_MAX_FAILURES = 5
LOGIN_LOCKOUT_MINUTES = 15
PASSWORD_RESET_TOKEN_MINUTES = 15

# Tests are fast: disable throttling unless a test overrides it.
REST_FRAMEWORK = {
    **REST_FRAMEWORK,  # noqa: F405
    "DEFAULT_THROTTLE_RATES": {"anon": "10000/min", "user": "10000/min"},
}

LOGGING["handlers"]["security_file"] = {"class": "logging.NullHandler"}  # noqa: F405
