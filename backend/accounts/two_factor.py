from __future__ import annotations

import base64
import io
import time

import pyotp
import qrcode
from django.conf import settings


def _totp(secret: str) -> pyotp.TOTP:
    return pyotp.TOTP(secret)


def provisioning_uri(secret: str, email: str) -> str:
    return _totp(secret).provisioning_uri(name=email, issuer_name="EventPass UZ")


def qr_data_uri(uri: str) -> str:
    image = qrcode.make(uri)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    return f"data:image/png;base64,{encoded}"


def verify_totp(secret: str, code: str, last_used_counter: int | None = None) -> tuple[bool, int | None]:
    """Verify a TOTP code and prevent reuse of the same 30-second step.

    A one-step clock drift window is allowed in both directions.
    """
    code = (code or "").strip().replace(" ", "")
    if not code.isdigit() or len(code) != 6:
        return False, None
    totp = _totp(secret)
    current_counter = int(time.time()) // 30
    for offset in (-1, 0, 1):
        counter = current_counter + offset
        expected = totp.at(counter * 30)
        if expected == code:
            if last_used_counter is not None and counter <= last_used_counter:
                return False, None
            return True, counter
    return False, None


def current_step() -> int:
    return int(time.time()) // 30
