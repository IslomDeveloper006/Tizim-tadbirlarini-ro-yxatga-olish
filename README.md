# EventPass — Tadbirlarni ro‘yxatga olish tizimi

**Variant 22.** Tadbirlar katalogi, ro‘yxatdan o‘tish, QR chipta, ko‘ngilli
tomonidan check-in, tashkilotchi uchun ABAC bilan cheklangan ishtirokchilar
ro‘yxati, administrator paneli va hash-zanjirli audit jurnali.

| Qatlam | Texnologiya |
|---|---|
| Backend | Python 3.13+, Django 5.2, Django REST Framework 3.16 |
| Ma’lumotlar bazasi | PostgreSQL 16 (psycopg 3) |
| Frontend | React 18, TypeScript, Vite 6, React Router 6 |
| Auth | Server-side session + CSRF, Argon2id, TOTP 2FA, Google OIDC (PKCE) |
| Sertifikat/test | Django test runner, 60 avtomatik test (T1–T12) |
| Deploy | Docker Compose (PostgreSQL + Gunicorn + build qilingan SPA) |

> **Muhim:** loyiha Firebase Auth / Auth0 / Clerk kabi tayyor autentifikatsiya
> xizmatlaridan foydalanmaydi. Login, sessiya, 2FA, Google OIDC tekshiruvi va
> parolni tiklash to‘liq o‘z kodimizda yozilgan.

---

## 1. Tez boshlash (Docker bilan — eng oson)

Talab: Docker Desktop.

```bash
cp .env.example .env          # Windows: copy .env.example .env
# .env ichida DJANGO_SECRET_KEY, TICKET_SECRET, FERNET_KEY ni almashtiring
docker compose up --build
```

`web` konteyneri migratsiyalarni bajaradi, demo ma’lumotlarni yaratadi va
Gunicorn’ni ko‘taradi. Brauzerda: **http://localhost:8000**

Demo akkauntlar (parol: `Ax-2402`):

| Rol | Email |
|---|---|
| Administrator | `admin@eventpass.uz` |
| Tashkilotchi (Islom) | `islom@gmail.com` |
| 2-tashkilotchi (ABAC testi uchun) | `organizer2@eventpass.uz` |
| Ko‘ngilli (Elbek) | `elbek@gmail.com` |
| Ishtirokchi (Shahzod) | `shahzod@gmail.com` |

---

## 1.1. PostgreSQL’siz tezkor demo (faqat lokal)

Agar lokal PostgreSQL paroli bo‘lmasa, `config.settings_local` (faqat
lokal, git’ga kirmaydi) faylli SQLite bilan ishlaydi. Production va testlar
PostgreSQL/xotira SQLite sxemasida qoladi.

```powershell
# config/settings_local.py ni yarating (config/settings.py dan import qilib,
# DATABASES ni sqlite3 ga, cookie’larni HTTP uchun False ga o‘zgartiring)
$env:DJANGO_SETTINGS_MODULE = "config.settings_local"
.\.venv\Scripts\python.exe backend\manage.py migrate
.\.venv\Scripts\python.exe backend\manage.py seed_demo
.\.venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8000
```

Frontend alohida: `cd frontend; npm install; npm run dev` → `http://localhost:5173`.
Ikkala xizmat ishlayotganda: **http://localhost:5173**.

---

## 2. Lokal ishga tushirish (PostgreSQL + Vite dev server)

### 2.1. PostgreSQL

```bash
docker run --name eventpass-db -e POSTGRES_DB=eventpass \
  -e POSTGRES_USER=eventpass -e POSTGRES_PASSWORD=eventpass \
  -p 5432:5432 -d postgres:16-alpine
```

### 2.2. Backend

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt -r backend\requirements-dev.txt

copy .env.example .env
# .env ni to'ldiring (SECRET_KEY, TICKET_SECRET, FERNET_KEY, POSTGRES_PASSWORD)

$env:DJANGO_SETTINGS_MODULE = "config.settings"
cd backend
python manage.py migrate
python manage.py seed_demo
python manage.py runserver 8000
```

### 2.3. Frontend

```powershell
cd frontend
npm install
npm run dev
```

Vite `http://localhost:5173` da ishlaydi va `/api` so‘rovlarini
`http://localhost:8000` ga proksi qiladi. Session cookie va CSRF cookie
same-origin bo‘lib qoladi (devda proksi orqali).

### 2.4. Testlar

Testlar PostgreSQL talab qilmaydi — ular xotiradagi SQLite’da ishlaydi
(`config/settings_test.py`). Bu CI uchun qulay, production esa faqat
PostgreSQL’dan foydalanadi.

```powershell
$env:DJANGO_SETTINGS_MODULE = "config.settings_test"
.\.venv\Scripts\python.exe backend\manage.py test accounts events audit -v 1
```

Kutilgan natija: **Ran 60 tests ... OK**.

---

## 3. Rollar va ruxsatlar

| Rol | Kod | Asosiy imkoniyatlar |
|---|---|---|
| Ishtirokchi | `participant` | Tadbirlarni ko‘rish, ro‘yxatdan o‘tish, o‘z QR chiptasi, bekor qilish |
| Tashkilotchi | `organizer` | Tadbir CRUD, **faqat o‘z tadbiri** ishtirokchilarini ko‘rish (ABAC) |
| Ko‘ngilli | `volunteer` | **Faqat** QR check-in |
| Administrator | `admin` | Rollar, bloklash, sessiyalar, audit; texnik istisno |

RBAC ruxsatlari `accounts/migrations/0002_seed_rbac.py` da seed qilinadi.
Har bir API endpoint `HasRBACPermission` bilan kerakli ruxsatni talab qiladi.

### Majburiy ABAC qoidasi

```
ruxsat = (rol == "organizer") VA (event.organizer_id == user.id)
```

`GET /api/events/<id>/registrations/` boshqa tashkilotchining tadbiri uchun
**403** qaytaradi, hatto tadbir UUID’si to‘g‘ri bo‘lsa ham. Qoida
`events/permissions.py` da va testda (`events/tests.py`) qat’iy tekshiriladi.

### Noyob funksiya — QR check-in

- Chipta tokeni: `EVT1.<registration_uuid>.<hmac_sha256>`.
- Imzo `TICKET_SECRET` bilan hisoblanadi; token bazada saqlanmaydi.
- Check-in faqat `volunteer` roli uchun (`checkin.perform`).
- Imzo noto‘g‘ri bo‘lsa, bazaga murojaat qilinmaydi.
- Takroriy check-in `409 already_checked_in`, bekor qilingan chipta
  `409 cancelled` qaytaradi.

---

## 4. Xavfsizlik talablari → kod xaritasi

Talab raqamlari topshiriq jadvalidagi raqamlar bilan bir xil.

### A. Autentifikatsiya

| Talab | Izoh | Kod / test |
|---|---|---|
| A1 | Login/parol bilan ro‘yxatdan o‘tish va kirish | `RegisterView`, `LoginView`, `accounts/urls.py`; `test_register_hashes_argon2id...`, `test_login_and_me` |
| A2 | Argon2id (barcha hash’lar `argon2$argon2id$...`, ochiq/MD5/SHA-1 yo‘q) | `PASSWORD_HASHERS = [Argon2PasswordHasher]`, `Argon2id` standart ish parametrlari |
| A3 | Parol siyosati: ≥10 belgi + keng tarqalgan parollar | `MinimumLengthValidator(10)`, `CommonPasswordValidator`, `validate_password`, `test_password_policy_rejects...` |
| A4 | Google OAuth Authorization Code + PKCE + `openid email profile` | `create_authorization_url`, `code_challenge_method=S256`, `scope`; `test_authorization_url_has_pkce_state_nonce_and_scopes` |
| A5 | `id_token` serverda: JWKS imzo, `iss`, `aud`, `exp`, `nonce`, `email_verified` | `verify_google_id_token`, `google.oauth2.id_token.verify_oauth2_token`; `test_fake_id_token_is_rejected`, `test_nonce_mismatch_is_rejected` |
| A6 | `state` CSRF uchun generatsiya qilinadi va qaytishda solishtiriladi | `OAuthState` (hash, session bog‘liqligi, TTL, bir martalik), `consume_state`; `test_callback_rejects_missing_or_invalid_state` |
| A7 | Bir email bilan parol va Google akkauntlari faqat tasdiqlangan email’da bog‘lanadi | `resolve_google_user`, `email_verified` tekshiruvi, conflict guard; `test_verified_google_email_links_existing_account`, `test_unverified_email_cannot_link` |

### B. Sessiya va tokenlar

| Talab | Izoh | Kod / test |
|---|---|---|
| B1 | Cookie: `HttpOnly`, `Secure` (production), `SameSite=Lax` | `SESSION_COOKIE_*`, `CSRF_COOKIE_*`; `test_session_cookie_flags` |
| B2 | Login’dan keyin sessiya ID yangilanadi | `establish_authenticated_session` → `cycle_key()`; `test_session_id_rotates_on_login` |
| B3 | Harakatsizlik (30 daq) va absolyut (12 soat) muddat | `SessionTimeoutMiddleware` + `UserSession` (serverda); `test_absolute_and_idle_timeouts_are_enforced` |
| B4 | Logout serverda bekor qiladi + “barcha qurilmalardan chiqish” | `LogoutView`, `LogoutAllView`, `revoke_all_sessions`; `test_logout_all_revokes_other_devices` |
| B5 | JWT yo‘q → access/refresh rotatsiyasi va `alg` talabi qo‘llanilmaydi | Loyiha faqat server-side session ishlatadi; JWT berilmaydi |

### C. Avtorizatsiya

| Talab | Izoh | Kod / test |
|---|---|---|
| C1 | 4 rol va ruxsatlar matritsasi (pastda) | `ROLE_PERMISSIONS` (`0002_seed_rbac.py`), `Role`, `RolePermission` |
| C2 | Har bir himoyalangan endpoint serverda deny-by-default | Global `IsAuthenticated` + `HasRBACPermission`; `required_permission` har view’da |
| C3 | Obyekt darajasi: faqat ruxsat etilgan yozuvlar (IDOR) | `participant=request.user`, `can_be_managed_by`; egalik bo‘yicha `/api/registrations/{id}/`; `test_idor_cancel_other_users_registration`, `test_registration_detail_is_object_scoped` |
| C4 | ABAC: tashkilotchi faqat o‘z tadbiri ishtirokchilarini ko‘radi | `can_view_event_registrations`, `EventViewSet.registrations`; **T12** bypass urinishlari |
| C5 | Admin rollarni beradi/oladi, o‘z rolini oshira olmaydi | `AdminRoleUpdateView`, self-change/last-admin/self-block himoyasi |

### D. Audit

| Talab | Izoh | Kod / test |
|---|---|---|
| D1 | Login/logout/xato/rol/ruxsat rad etish: vaqt, foydalanuvchi, IP, natija | `log_event`, `AccessAuditMiddleware`, `AuditLog` jadvali |
| D2 | Jurnalda sir yo‘q; `client_secret` kodda emas, `.env` da | `safe_metadata`, `.env.example`, `.gitignore`; `test_metadata_is_sanitized` |

**Ruxsatlar matritsasi** (rol × ruxsat kodi):

| Ruxsat kodi | participant | organizer | volunteer | admin |
|---|:---:|:---:|:---:|:---:|
| `event.read` | ✓ | ✓ | ✓ | ✓ |
| `event.create` | — | ✓ | — | ✓ |
| `event.update` / `event.delete` | — | ✓ (faqat o‘zi) | — | ✓ |
| `registration.create` | ✓ | — | — | ✓ |
| `registration.read.own` / `registration.cancel.own` | ✓ | — | — | ✓ |
| `registration.read.event` | — | ✓ (faqat o‘zi) | — | ✓ |
| `checkin.perform` | — | — | ✓ | ✓ |
| `admin.users.manage` / `admin.audit.read` | — | — | — | ✓ |

**Qo‘shimcha himoyalar** (topshirish jadvalidan tashqari): CSRF barcha unsafe
so‘rovlarda, 2FA, brute-force lockout, bir martalik parol tiklash,
mass-assignment himoyasi, `X-Frame-Options: DENY`, `nosniff`,
`Referrer-Policy`, throttling, hash-zanjirli audit.

### Testlar T1–T12

To‘liq matritsa: [`docs/SECURITY_TESTS.md`](docs/SECURITY_TESTS.md).
**T12** — variant 22 qoidasini (ABAC) chetlab o‘tishga qaratilgan urinishlar:
to‘g‘ridan-to‘g‘ri UUID, query parametrlari, `organizer_id` mass-assignment,
rol oshirish, begona chipta bilan check-in; barchasi `403`/`400` va hech qanday
ma’lumot sizmaydi.

---

## 5. API qisqacha

Swagger: **http://localhost:8000/api/docs/** · Schema: `/api/schema/`

### Auth (`/api/auth/`)

| Metod | Yo‘l | Vazifa |
|---|---|---|
| GET | `csrf/` | CSRF cookie olish |
| POST | `register/` | Ro‘yxatdan o‘tish (default: participant) |
| POST | `login/` | Login (2FA bo‘lsa `twofa_required`) |
| POST | `2fa/verify/` | TOTP yoki backup kod |
| POST | `2fa/setup/`, `2fa/confirm/`, `2fa/disable/` | 2FA boshqaruvi |
| POST | `2fa/backup-codes/` | Zaxira kodlarni qayta yaratish |
| GET/PATCH | `me/` | Profil |
| POST | `logout/`, `logout-all/` | Chiqish |
| GET | `sessions/` | Faol sessiyalar |
| POST | `sessions/<id>/revoke/` | Sessiyani bekor qilish |
| POST | `password-reset/request/`, `password-reset/confirm/` | Parolni tiklash |
| POST | `google/start/`, GET `google/callback/` | Google OIDC |
| GET | `admin/users/`, `admin/roles/`, `admin/stats/`, `admin/sessions/` | Admin |
| PUT | `admin/users/<id>/roles/` | Rollarni almashtirish |
| POST | `admin/users/<id>/block/` | Bloklash / blokdan chiqarish |

### Events (`/api/`)

| Metod | Yo‘l | Vazifa |
|---|---|---|
| GET/POST | `events/` | Katalog / yaratish |
| GET/PATCH/DELETE | `events/<uuid>/` | Tadbir |
| GET | `events/mine/` | O‘z tadbirlarim |
| GET | `events/<uuid>/registrations/` | ABAC ishtirokchilar ro‘yxati |
| POST | `events/<uuid>/register/` | Ro‘yxatdan o‘tish |
| GET | `registrations/my/` | Mening chiptalarim |
| POST | `registrations/<uuid>/cancel/` | Bekor qilish |
| POST | `checkin/` | QR check-in (faqat ko‘ngilli) |
| GET | `audit/logs/` | Audit (faqat admin) |
| GET | `audit/verify/` | Hash-zanjirni tekshirish |

---

## 6. Demo stsenariy (5 daqiqa)

1. `shahzod@gmail.com` (Shahzod) bilan kirib, “Yoshlar innovatsiya forumi”ga
   ro‘yxatdan o‘ting → QR chipta paydo bo‘ladi.
2. `elbek@gmail.com` (Elbek) bilan kirib, `/checkin` sahifasida QR’ni skanerlang
   yoki token nusxasini kiriting → check-in muvaffaqiyatli.
3. Xuddi shu tokenni qayta kiriting → `409 already_checked_in`.
4. `islom@gmail.com` (Islom) bilan kirib, o‘z tadbiri ishtirokchilarini ko‘ring.
   `organizer2` tadbirining UUID’siga API orqali murojaat qiling → `403`.
5. `admin@eventpass.uz` bilan audit jurnalini oching va “Hash-zanjirni
   tekshirish” tugmasini bosing.
6. Sozlamalarda 2FA’ni yoqing, chiqib, qayta kiring → TOTP talab qilinadi.

To‘liq video ssenariy: [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md).

---

## 7. Loyiha tuzilishi

```
backend/
  accounts/        # User, Role, UserSession, 2FA, OAuth, auth views
  events/          # Event, Registration, QR token, ABAC, check-in
  audit/           # Append-only hash-chain audit
  common/          # crypto, pagination, exceptions, test helpers
  config/          # settings, urls, env, wsgi/asgi
frontend/
  src/api/         # fetch client + CSRF
  src/auth/        # AuthContext
  src/components/  # Layout, QR scanner, ticket QR, guards
  src/pages/       # login, events, tickets, check-in, organizer, admin
docs/
  REPORT.md        # 10–15 betlik hisobot
  SECURITY_TESTS.md# T1–T12 test matrix
  DEMO_SCRIPT.md   # video ssenariy
Dockerfile / docker-compose.yml
.env.example
```

---

## 8. Production checklist

- [ ] `.env` da barcha sirlar almashtirilgan, git’ga tushmagan.
- [ ] `DJANGO_DEBUG=False`, HTTPS orqasida `SESSION_COOKIE_SECURE=True`,
      `CSRF_COOKIE_SECURE=True`, `SECURE_SSL_REDIRECT=True`,
      `SECURE_HSTS_SECONDS=31536000`.
- [ ] `DJANGO_ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS`
      real domenga moslangan.
- [ ] PostgreSQL backup va `pg_dump` strategiyasi.
- [ ] Google Cloud Console’da redirect URI:
      `https://<domain>/api/auth/google/callback/`.
- [ ] `python manage.py verify_audit_chain` monitoringga qo‘shilgan.

## 9. Litsenziya

O‘quv loyihasi (individual topshiriq). Kod topshiriq maqsadlarida erkin
foydalaniladi.
