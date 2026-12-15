# EventPass — tadbirlarni ro‘yxatga olish tizimi

**Individual loyiha hisoboti · Variant 22**

| | |
|---|---|
| Mavzu | Tadbirlarni ro‘yxatga olish tizimi (Event Registration System) |
| Backend | Python 3.13+, Django 5.2, Django REST Framework 3.16 |
| Ma’lumotlar bazasi | PostgreSQL 16 (psycopg 3) |
| Frontend | React 18, TypeScript, Vite 6, React Router 6 |
| Autentifikatsiya | O‘z kodimiz: server-side session, CSRF, Argon2id, TOTP, Google OIDC + PKCE |
| Testlar | 60 avtomatik test (T1–T12 talablari qamrab olingan) |
| Deploy | Docker Compose: PostgreSQL + Gunicorn + build qilingan SPA |

---

## 1. Kirish va masala qo‘yilishi

Zamonaviy tadbirlar (konferensiya, forum, seminar, trening) ko‘pincha yuzlab
ishtirokchini qabul qiladi. Ro‘yxatni qog‘oz daftar yoki elektron jadval orqali
yuritish quyidagi muammolarni keltiradi:

1. **Takroriy va yo‘qolgan yozuvlar** — bir ishtirokchi bir necha marta
   ro‘yxatdan o‘tadi yoki ro‘yxatdan o‘tgani tasdiqlanmaydi.
2. **Kirishni nazorat qilish qiyinligi** — tadbir eshigida ishtirokchini tez va
   ishonchli tekshirish zarur.
3. **Maxfiylik** — ishtirokchilar ro‘yxati (ism, email) faqat tadbirni
   tashkil etgan tashkilotchiga ko‘rinishi kerak, boshqa tashkilotchiga emas.
4. **Audit** — “kim, qachon, qaysi amalni bajardi” savoliga ishonchli javob
   bo‘lishi, jurnal o‘zgartirilmasligi kerak.
5. **Hisob xavfsizligi** — parollar, sessiyalar, 2FA va tashqi OAuth oqimi
   sanoat amaliyotiga mos himoyalangan bo‘lishi kerak.

**EventPass** ana shu muammolarni hal qiluvchi to‘liq stackli veb-ilova.
Loyiha O‘zbekiston sharoitida o‘quv jarayonida foydalanish uchun mo‘ljallangan,
interfeys to‘liq o‘zbek tilida.

### 1.1. Loyihaning maqsadi

- Tadbirlarni yaratish, e’lon qilish va katalogda ko‘rsatish.
- Ishtirokchilarni ro‘yxatdan o‘tkazish va sig‘imni nazorat qilish.
- Har bir ishtirokchiga **imzolangan QR chipta** berish.
- Ko‘ngilli tomonidan **check-in** (tadbirga kelganini tasdiqlash).
- Tashkilotchiga faqat **o‘z tadbiri** ishtirokchilarini ko‘rsatish (ABAC).
- Administrator uchun foydalanuvchilar, rollar, sessiyalar va audit paneli.
- Barcha majburiy xavfsizlik talablarini (A1–A7, B1–B5, C1–C5, D1–D2)
  kodda va testlarda isbotlash.

### 1.2. Nima uchun bu yechim

Tayyor autentifikatsiya xizmatlari (Firebase Auth, Auth0, Clerk) topshiriq
shartiga ko‘ra taqiqlangan. Shuning uchun login, sessiya, 2FA, parolni tiklash
va Google OAuth tekshiruvi **butunlay loyiha kodida** yozilgan. Bu yondashuv
o‘quv nuqtai nazaridan ham qimmatli: har bir himoya mexanizmi o‘z qo‘li bilan
qurilgani uchun uning ishlashini tushunish va test bilan isbotlash oson.

---

## 2. Tizim arxitekturasi

### 2.1. Umumiy ko‘rinish

```
┌──────────────────────────── Brauzer ────────────────────────────┐
│  React SPA (Vite)                                               │
│  - sahifalar, formalar, QR skaner (BarcodeDetector)             │
│  - session cookie (HttpOnly) + X-CSRFToken header               │
└───────────────────────────────┬─────────────────────────────────┘
                                │ HTTPS / JSON
┌───────────────────────────────▼─────────────────────────────────┐
│  Django + DRF                                                   │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐             │
│  │ accounts     │ │ events       │ │ audit        │             │
│  │ auth, 2FA,   │ │ CRUD, QR,    │ │ hash-chain,  │             │
│  │ OAuth, admin │ │ ABAC,checkin │ │ admin API    │             │
│  └──────┬───────┘ └──────┬───────┘ └──────┬───────┘             │
│         └────────────────┴────────────────┘                     │
│                    Django ORM                                   │
└───────────────────────────────┬─────────────────────────────────┘
                                │ psycopg 3
┌───────────────────────────────▼─────────────────────────────────┐
│  PostgreSQL 16                                                  │
│  users, roles, sessions, events, registrations, audit_logs      │
└─────────────────────────────────────────────────────────────────┘
```

SPA va API bir domenda joylashishi mumkin (Django `frontend/dist/index.html`
ni ham beradi). Bu holatda cookie same-origin bo‘ladi va CSRF/CORS sozlash
soddalashadi. Dev rejimida Vite `/api` ni `http://localhost:8000` ga proksi
qiladi — natija bir xil.

### 2.2. Backend ilovalari

| Ilova | Vazifa |
|---|---|
| `config` | Sozlamalar, URL routing, WSGI/ASGI, env o‘qish |
| `accounts` | `User`, `Role`, `UserSession`, 2FA, OAuth, auth va admin API |
| `events` | `Event`, `Registration`, QR token, ABAC, check-in |
| `audit` | `AuditLog`, hash-zanjir, sanitizatsiya, admin API |
| `common` | Fernet shifrlash, pagination, exception handler, test helper |

Har bir ilova o‘z migratsiyalari, testlari va URL’lariga ega. Bu modulli
tuzilma kodni kengaytirishni osonlashtiradi: masalan, kelajakda to‘lov yoki
xabar yuborish moduli alohida ilova sifatida qo‘shiladi.

### 2.3. Ma’lumotlar modeli

Asosiy jadvallar (soddalashtirilgan):

```
User 1───N UserRole N───1 Role 1───N RolePermission N───1 Permission
 │
 ├──1───N UserSession          (session_key_hash, idle/absolute, revoked_at)
 ├──1───N LoginAttempt         (email, ip, success, created_at)
 ├──1───N PasswordResetToken   (token_hash, expires_at, used_at)
 ├──1───N OAuthState           (state_hash, nonce, code_verifier_enc, expires_at)
 ├──1───1 TwoFactorSettings    (totp_secret_enc, backup_codes_hashed)
 ├──1───N Event (organizer)
 └──1───N Registration (participant)

Event 1───N Registration
Registration: status (registered/cancelled), checked_in_at, checked_in_by
AuditLog: prev_hash → entry_hash zanjiri, actor, action, outcome, metadata
```

Muhim qarorlar:

- **`User`** — `AbstractBaseUser` asosida, login maydoni `email` (unikal,
  lowercase). `username` yo‘q.
- **Rollar** — `UserRole` orqali ko‘pdan-ko‘pga. Bu bir foydalanuvchiga bir
  nechta rol berish imkonini beradi (masalan, `organizer` + `participant`).
- **Sessiyalar** — Django sessiya jadvalidan tashqari `UserSession` yozuvi
  saqlanadi: bu revoke, idle/absolute timeout va “faol qurilmalar” uchun
  yagona haqiqat manbai.
- **QR chipta** — token bazada saqlanmaydi; u `registration.id` va HMAC
  imzosidan deterministik hosil qilinadi. Baza sizib chiqsa ham, maxfiy
  kalit bo‘lmasa token yasab bo‘lmaydi.
- **Audit** — har bir yozuv oldingi yozuvning hash’ini o‘z ichiga oladi.
  O‘zgartirish yoki o‘chirish zanjirni buzadi.

---

## 3. Rollar va ruxsatlar (RBAC + ABAC)

### 3.1. Rollar

| Rol | Kod | Vazifasi |
|---|---|---|
| Ishtirokchi | `participant` | Katalog, ro‘yxatdan o‘tish, o‘z chiptasi, bekor qilish |
| Tashkilotchi | `organizer` | Tadbir CRUD, o‘z ishtirokchilari (ABAC) |
| Ko‘ngilli | `volunteer` | Faqat QR check-in |
| Administrator | `admin` | Rollar, bloklash, sessiyalar, audit (texnik istisno) |

Ruxsatlar `accounts/constants.py` da aniqlanib,
`accounts/migrations/0002_seed_rbac.py` migratsiyasida seed qilinadi:
`event.read`, `event.create`, `event.update`, `event.delete`,
`registration.create`, `registration.read.own`, `registration.cancel.own`,
`registration.read.event`, `checkin.perform`, `admin.users.manage`,
`admin.audit.read`.

| Ruxsat kodi | participant | organizer | volunteer | admin |
|---|:---:|:---:|:---:|:---:|
| `event.read` | ✓ | ✓ | ✓ | ✓ |
| `event.create` | — | ✓ | — | ✓ |
| `event.update` / `event.delete` | — | ✓ | — | ✓ |
| `registration.create` | ✓ | — | — | ✓ |
| `registration.read.own` / `registration.cancel.own` | ✓ | — | — | ✓ |
| `registration.read.event` | — | ✓ | — | ✓ |
| `checkin.perform` | — | — | ✓ | ✓ |
| `admin.users.manage` / `admin.audit.read` | — | — | — | ✓ |

Ko‘ngillida faqat `event.read` va `checkin.perform` bor — bu “faqat check-in”
talabini RBAC darajasida ta’minlaydi.

### 3.2. Majburiy ABAC qoidasi

Topshiriqning markaziy talabi:

```
ruxsat = (foydalanuvchi roli == "organizer") VA (event.organizer_id == user.id)
```

Bu qoida `events/permissions.py` da funksiya sifatida yozilgan va
`EventViewSet.registrations` action’ida qo‘llanadi. Faqat administrator
texnik istisno sifatida barcha tadbirlarni ko‘radi.

Muhim jihat: tekshiruv **obyekt darajasida**, UUID’ni bilish bilan chetlab
o‘tilmaydi. Boshqa tashkilotchining tadbiri UUID’siga to‘g‘ridan-to‘g‘ri
murojaat qilinsa ham `403` qaytadi. Bu T2 testida isbotlangan.

### 3.3. Mass-assignment himoyasi

Ro‘yxatdan o‘tishda `role`, `roles`, `is_staff`, `is_superuser` maydonlari
serializer tomonidan qabul qilinmaydi. Tadbir yaratishda `EventCreateSerializer`
faqat `title, description, venue, starts_at, ends_at, status, capacity`
maydonlarini oladi — `organizer` maydonini yuborib tadbirni boshqa nomga
yozib bo‘lmaydi. Profil yangilashda faqat `full_name` ruxsat etilgan.

Chipta ma’lumotini olish uchun `GET /api/registrations/{id}/` endpointi ham
`participant=request.user` filtri bilan obyekt darajasida tekshiradi. Frontend
`my_registrations` ro‘yxatining faqat birinchi 100 yozuvini skanlash o‘rniga
shu endpointdan foydalanadi, shuning uchun sahifalash tufayli chipta “yo‘q”
deb ko‘rsatilmaydi.

### 3.4. Administrator himoyasi (C5)

- Administrator **o‘z rolini o‘zgartira olmaydi** (`403`).
- Administrator **o‘zini bloklay olmaydi** (`403`).
- **Oxirgi admin** rolini olib tashlash yoki bloklash bloklanadi (`400`).
- Har bir urinish audit jurnaliga `admin.role_change.denied`,
  `admin.self_block.denied` kabi yozuvlar bilan tushadi.

---

## 4. Autentifikatsiya va sessiya boshqaruvi

### 4.1. Ro‘yxatdan o‘tish, login va parollar (A1–A3)

- **A1:** `RegisterView` va `LoginView` orqali email/parol bilan
  ro‘yxatdan o‘tish va kirish; default rol `participant`.
- Faqat `Argon2PasswordHasher` ishlatiladi (Django’ning standart Argon2id
  parametrlari). MD5/SHA-1/plaintext umuman yo‘q.
- Minimal uzunlik 10 belgi, Django’ning `CommonPasswordValidator`,
  `NumericPasswordValidator`, `UserAttributeSimilarityValidator` lari yoqilgan.
- Parol hech qachon logga yoki audit metadata’siga yozilmaydi
  (`safe_metadata` qora ro‘yxati).
- Test: hash `argon2$argon2id$...` bilan boshlanishi tekshiriladi.

### 4.2. Server-side sessiya (B1–B4; B5 JWT uchun — qo‘llanilmaydi)

Login muvaffaqiyatli bo‘lganda:

1. Django sessiyasi yaratiladi va **session ID rotatsiya qilinadi**
   (session fixation himoyasi).
2. `UserSession` yozuvi yaratiladi: `session_key_hash`, IP, User-Agent,
   `idle_expires_at`, `absolute_expires_at`.
3. Cookie: `HttpOnly`, `SameSite=Lax`, production’da `Secure`.

`SessionTimeoutMiddleware` har bir so‘rovda:

- sessiya yozuvini topadi va hash’ni tekshiradi;
- `revoked_at` bo‘lsa yoki 30 daqiqa idle / 12 soat absolute o‘tgan bo‘lsa,
  sessiyani bekor qiladi va API’ga `401 session_expired` qaytaradi;
- aks holda idle oynani siljitadi (lekin absolute chegaradan oshirmaydi).

Logout joriy sessiyani, `logout-all` esa barcha qurilmalarni bekor qiladi.
Parol tiklanganda yoki hisob bloklanganda ham barcha sessiyalar bekor qilinadi.
**B5:** tizim JWT bermaydi, shuning uchun access/refresh rotatsiyasi va qat’iy
`alg` talabi qo‘llanilmaydi (server-side sessiya ishlatiladi).

### 4.3. Qo‘shimcha himoya: 2FA — TOTP

- `pyotp` bilan RFC 6238 TOTP (30 soniya, 6 raqam).
- Sir Fernet bilan **shifrlab** saqlanadi (`totp_secret_enc`).
- Yoqish ikki qadam: `setup` (QR + secret) → `confirm` (kod tekshirish).
- O‘chirish uchun parol **va** joriy kod talab qilinadi.
- Zaxira kodlar bir martalik, faqat hash’i saqlanadi.
- Replay himoyasi: oxirgi ishlatilgan vaqt qadami saqlanadi, bir kod ikki
  marta qabul qilinmaydi.
- Login oqimi: parol to‘g‘ri bo‘lsa `twofa_required` va qisqa muddatli
  “pending” sessiya; TOTP tasdiqlangach to‘liq sessiya yaratiladi.

### 4.4. Google OAuth 2.0 + OIDC (A4–A7)

Oqim:

1. `POST /api/auth/google/start/` — server `state`, `nonce`, PKCE
   `code_verifier` yaratadi. `code_challenge = BASE64URL(SHA256(verifier))`.
   State va verifier Fernet bilan shifrlanadi, TTL 10 daqiqa. **`state`** sessiya
   bilan bog‘lanadi va qaytishda bir marta solishtiriladi (**A6**).
2. Foydalanuvchi Google rozilik ekraniga yo‘naltiriladi
   (`openid email profile` scope).
3. `GET /api/auth/google/callback/` — server `state`ni tekshiradi, `code`ni
   `code_verifier` bilan tokenga almashtiradi.
4. **`id_token` serverda** tekshiriladi (**A5**):
   - imzo Google JWKS orqali (`verify_oauth2_token`);
   - `iss` = `https://accounts.google.com`;
   - `aud` = `GOOGLE_CLIENT_ID`;
   - `exp` muddati;
   - `nonce` kutilgan qiymatga teng;
   - `email_verified` = `true`.
5. **`email_verified=true` bo‘lgandagina** (A7) bir xil email bo‘yicha mavjud
   parol akkaunti bilan xavfsiz bog‘lanadi yoki yangi `participant` yaratiladi.
   Redirect faqat `FRONTEND_URL` ga.

Testlarda soxta token, nonce nomuvofiqligi, tasdiqlanmagan email va noto‘g‘ri
state rad etilishi tekshiriladi.

### 4.5. Qo‘shimcha himoya: brute-force

- `LoginAttempt` jadvalida har bir urinish (email, IP, natija) saqlanadi.
- 15 daqiqalik oynada 5 marta xato → 15 daqiqa blok.
- Bloklangan holatda `429` va `Retry-After` header qaytadi.
- Muvaffaqiyatli login hisoblagichni tozalaydi.
- 2FA kodlari uchun ham alohida urinish limiti bor.

### 4.6. Qo‘shimcha himoya: parolni tiklash

- `POST password-reset/request/` har doim bir xil javob qaytaradi
  (account enumeration yo‘q).
- Token — 32 baytli tasodifiy qiymat; bazada faqat SHA-256 hash’i.
- Amal muddati 15 daqiqa, bir martalik (`used_at`).
- Tiklangach barcha sessiyalar bekor qilinadi.
- Email yo‘q bo‘lsa ham token yaratilmaydi, lekin javob bir xil.

---

## 5. Tadbirlar, ro‘yxatdan o‘tish va QR check-in

### 5.1. Tadbir hayot sikli

`draft → published → completed` yoki `cancelled`. Faqat `published` tadbirga
ro‘yxatdan o‘tish mumkin. Boshlanish vaqti o‘tgan tadbirga ro‘yxatdan
o‘tish rad etiladi. Sig‘im to‘lgan bo‘lsa `409 event_full`. Tashkilotchi
o‘z tadbirini tahrirlaydi/o‘chiradi; boshqasining tadbiriga `403`.

### 5.2. Ro‘yxatdan o‘tish

- Bir foydalanuvchi bir tadbirga faqat bir marta (DB unique constraint).
- Bekor qilingan chipta qayta faollashtirilmaydi — yangi ro‘yxat kerak
  (yoki biznes qoidasiga ko‘ra qayta ro‘yxatdan o‘tish mumkin, lekin
  takroriy aktiv yozuv bo‘lmaydi).
- `capacity` va `participant_count` poyga holatlariga qarshi tranzaksiya
  ichida tekshiriladi.

### 5.3. QR chipta

Token formati:

```
EVT1.<registration_uuid>.<hmac_sha256_hex>
```

Imzo `TICKET_SECRET` bilan hisoblanadi. Token bazada **saqlanmaydi** —
har safar `registration.id` dan qayta hisoblanadi. Bu:
- bazada chipta sirlarining ko‘payishini oldini oladi;
- tokenni qalbakilashtirishni maxfiy kalitsiz imkonsiz qiladi;
- bekor qilingan chiptani serverda baribir rad etish imkonini beradi.

### 5.4. Check-in

`POST /api/checkin/` faqat `volunteer` roli uchun (`checkin.perform`):

1. Token formati va HMAC imzosi tekshiriladi. Noto‘g‘ri bo‘lsa — bazaga
   murojaat qilinmasdan `400 invalid_ticket`.
2. Registratsiya topiladi; bekor qilingan bo‘lsa `409 cancelled`.
3. Allaqachon check-in qilingan bo‘lsa `409 already_checked_in`.
4. Aks holda `checked_in_at` va `checked_in_by` yoziladi, auditga
   `checkin.performed` tushadi.
5. Tashkilotchi yoki ishtirokchi urinsa `403 volunteer_only`.

Frontend’da QR `BarcodeDetector` brauzer API’si bilan skanerlanadi
(ziddiyatsiz, kutubxonasiz); kamera mavjud bo‘lmasa token qo‘lda kiritiladi.
Chipta QR’i `qrcode` paketi bilan canvas’ga chiziladi.

---

## 6. Audit jurnali (D1), sirlar va hash-zanjir (qo‘shimcha / D2)

### 6.1. Yoziladigan hodisalar (D1)

`auth.login`, `auth.login_failed`, `auth.logout`, `auth.register`,
`auth.password_reset`, `auth.2fa_enabled`, `admin.role_changed`,
`admin.user_blocked`, `event.created`, `event.updated`, `event.deleted`,
`registration.created`, `registration.cancelled`, `checkin.performed`,
`checkin.denied`, `access.denied`, `csrf.denied` va boshqalar.

Har bir yozuv: vaqt, aktyor, amal, obyekt turi/ID, natija (`success`,
`denied`, `failure`), IP, User-Agent, metadata.

### 6.2. Sanitizatsiya va sirlar (D2)

Jurnalda parol, token va maxfiy kalitlar saqlanmaydi. Google
`client_secret` kodda emas, `.env` da (`GOOGLE_CLIENT_SECRET`); haqiqiy `.env`
`.gitignore` orqali repozitoriyga kirmaydi, `.env.example` da faqat placeholder
bor. `SECRET_KEY`, `TICKET_SECRET`, `FERNET_KEY` ham shunday.

`safe_metadata` funksiyasi quyidagi kalitlarni **butunlay olib tashlaydi**:
`password`, `new_password`, `old_password`, `token`, `access_token`,
`refresh_token`, `id_token`, `code`, `code_verifier`, `secret`,
`totp_secret`, `backup_codes`, `authorization`, `cookie`, `csrfmiddlewaretoken`.
Bu tasodifan sirni jurnalga yozib qo‘yishning oldini oladi.

### 6.3. Qo‘shimcha himoya: hash-zanjir

```
entry_hash = SHA256(prev_hash | created_at | actor_id | action |
                    target_type | target_id | outcome | ip |
                    user_agent | canonical_json(metadata))
```

`AuditChain` jadvali (bitta qator) oxirgi hash’ni saqlaydi va
`select_for_update()` bilan tranzaksiya ichida yangilanadi. Yozuvlar faqat
qo‘shiladi: API’da PATCH/DELETE yo‘q (`405`), faqat admin o‘qiy oladi.

`verify_chain()` barcha yozuvlarni qayta hisoblab, `prev_hash` va
`entry_hash` mosligini tekshiradi. `python manage.py verify_audit_chain`
buyrug‘i va admin panelidagi “Hash-zanjirni tekshirish” tugmasi shu
funksiyadan foydalanadi. Bitta yozuv o‘zgartirilsa yoki o‘chirilsa, zanjir
buziladi va qaysi ID’da buzilgani ko‘rsatiladi.

Audit yozish muvaffaqiyatsiz bo‘lsa ham foydalanuvchi so‘rovi buzilmaydi:
xato `logs/security.log` ga yoziladi (fail-safe, lekin jim emas).

---

## 7. Frontend

### 7.1. Tuzilma

- `src/api/client.ts` — `fetch` wrapper: `credentials: "include"`,
  CSRF cookie’ni o‘qib `X-CSRFToken` header qo‘shadi, `401`da auth holatini
  tozalaydi.
- `src/auth/AuthContext.tsx` — `user`, `roles`, `can(permission)`,
  `hasRole(...)`; sahifa ochilganda `/api/auth/me/` orqali sessiyani tiklaydi.
- `ProtectedRoute` / `GuestRoute` — autentifikatsiya va rol bo‘yicha
  yo‘naltirish.
- `Layout` — rolga mos navigatsiya (check-in faqat ko‘ngillida).
- Sahifalar: Login, Register, TwoFactor, AuthCallback, ResetPassword,
  Dashboard, Events, EventDetail, EventForm, OrganizerEvents, Participants,
  MyTickets, CheckIn, Security, AdminUsers, AdminAudit, NotFound.

### 7.2. Dizayn

`styles.css` da CSS o‘zgaruvchilari asosidagi yengil design system:
kartalar, jadvallar, formalar, tugmalar, badge’lar, modal, toast, skeleton.
Interfeys mobil qurilmalarga moslashgan (responsive grid, sidebar
yig‘ilishi). Rang palitrasi: chuqur ko‘k + firuza aksent, holatlar uchun
yashil/sariq/qizil.

### 7.3. Muhim UX qarorlari

- Login sahifasida demo akkauntlar “chip” ko‘rinishida — tekshiruvchi
  uchun qulay.
- Tadbir kartasida sig‘im, sana, joy va ro‘yxat holati bir qarashda.
- QR chipta modal oynada katta ko‘rsatiladi; token nusxalash tugmasi bor.
- Check-in natijasi katta, rangli panelda: muvaffaqiyat / takroriy /
  yaroqsiz.
- Admin panelida o‘z qatoridagi xavfli tugmalar o‘chirilgan va tushuntirish
  bilan.
- Barcha xatolar serverning `{detail, code}` formatidan o‘qib, o‘zbekcha
  xabar sifatida ko‘rsatiladi.

---

## 8. Testlash

### 8.1. Strategiya

Testlar Django test runner’ida, `config.settings_test` bilan ishlaydi:
xotiradagi SQLite, Argon2id, locmem email, throttling deyarli o‘chirilgan.
Bu tez va CI’da PostgreSQL talab qilmaydi. Production sozlamalari esa faqat
PostgreSQL’ga qaratilgan.

Testlar uch guruhga bo‘lingan:

- `accounts/tests.py` — ro‘yxat, parol, login, lockout, 2FA, reset, sessiya,
  OAuth, admin.
- `events/tests.py` — tadbir CRUD, ABAC, IDOR, ro‘yxat, QR check-in.
- `audit/tests.py` — sanitizatsiya, hash-zanjir, admin-only, immutability.
- `accounts/tests_csrf.py` — CSRF (login/register dahil).

### 8.2. Natija

```
Found 60 test(s).
System check identified no issues (0 silenced).
Ran 60 tests ... OK
```

### 8.3. T1–T12 xaritasi

| № | Tahdid | Asosiy test | Natija |
|---|---|---|---|
| T1 | IDOR | `test_idor_cancel_other_users_registration` | `404`, ma’lumot o‘zgarmaydi |
| T2 | ABAC | `test_organizer_only_sees_own_event_participants_abac` | `403` begona tadbirga |
| T3 | Rol eskalatsiyasi | `test_mass_assignment_cannot_escalate_role` | rol e’tiborsiz |
| T4 | Autentifikatsiyasiz kirish | `test_logout_invalidates_old_cookie` | `401` |
| T5 | CSRF | `test_login_without_csrf_token_is_rejected` | `403` |
| T6 | Brute-force | `test_bruteforce_locks_after_five_failures` | `429` |
| T7 | Sessiya | `test_session_id_rotates_on_login`, timeout testlari | rotatsiya, `401` |
| T8 | Parol saqlash | `test_register_hashes_argon2id_...` | Argon2id |
| T9 | 2FA replay | `test_totp_login_and_replay_protection` | ikkinchi kod `401` |
| T10 | Google OIDC | PKCE/state/nonce/imzo testlari | soxta token rad |
| T11 | Reset | `test_reset_token_is_single_use_...` | bir martalik |
| T12 | **Variant 22 ABAC qoidasini chetlab o‘tish urinishlari** | `events.tests.VariantRuleBypassTests` (9 test) | UUID, query parametrlari, `organizer_id`, rol oshirish, begona chipta — barchasi `403`/`400`; ma’lumot sizmaydi |

To‘liq matritsa `docs/SECURITY_TESTS.md` da.

### 8.4. Qo‘lda tekshirish stsenariysi

1. Participant bilan forumga ro‘yxatdan o‘tish → QR chipta.
2. Volunteer bilan check-in → `200`; takror → `409`; soxta token → `400`.
3. Organizer bilan o‘z ishtirokchilarini ko‘rish → `200`.
4. Organizer2 tadbiri UUID’si bilan murojaat → `403`.
5. Admin bilan audit → “Hash-zanjir butun”.
6. 2FA yoqish → chiqish → qayta login → TOTP talab.

---

## 9. Deploy va konfiguratsiya

### 9.1. Docker Compose

`docker compose up --build` ikkita xizmatni ko‘taradi:

- `db` — PostgreSQL 16, healthcheck bilan, `pgdata` volume;
- `web` — multi-stage build: Node 22’da SPA build, Python 3.13’da
  Gunicorn. Ishga tushishda `migrate` va `seed_demo` bajariladi.

Bitta origin (`http://localhost:8000`) — cookie, CSRF va CORS uchun eng
sodda yo‘l.

### 9.2. Muhit o‘zgaruvchilari

`.env.example` barcha kalitlarni hujjatlashtiradi: Django secret, PostgreSQL,
Fernet, TICKET_SECRET, Google OAuth, email, sessiya va lockout parametrlari.
Haqiqiy `.env` `.gitignore`da — repoga tushmaydi. `SECRET_KEY`,
`TICKET_SECRET`, `FERNET_KEY` uchun namuna qiymatlar emas, generatsiya
buyruqlari ko‘rsatilgan.

### 9.3. Production checklist

- `DJANGO_DEBUG=False`, HTTPS, `SESSION_COOKIE_SECURE=True`,
  `CSRF_COOKIE_SECURE=True`, `SECURE_SSL_REDIRECT=True`, HSTS.
- `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS` real
  domenga mos.
- Google Cloud Console’da redirect URI aniq:
  `https://<domain>/api/auth/google/callback/`.
- `verify_audit_chain` ni monitoringga qo‘shish.
- PostgreSQL zaxira nusxalari (`pg_dump`) va tiklash mashqi.

---

## 10. Muammolar va yechimlar

| Muammo | Yechim |
|---|---|
| DRF’da login/register CSRF’siz o‘tib ketishi | `CsrfSessionAuthentication` barcha unsafe so‘rovlarda CSRF tekshiradi |
| Cookie expiry’ga ishonib bo‘lmaydi | `SessionTimeoutMiddleware` DB’dagi yozuvni autoritet qiladi |
| UUID’ni bilish bilan IDOR | Har bir obyekt uchun egalik tekshiruvi; testlar |
| Auditni jimgina o‘zgartirish | Hash-zanjir + admin-only + `verify_chain` |
| QR tokenni bazada saqlash xavfi | Deterministik HMAC token, bazada saqlanmaydi |
| Sirlarning logga tushishi | `safe_metadata` qora ro‘yxati + test |
| 2FA sirining bazada ochiq yotishi | Fernet shifrlash |
| Parol tiklashda enumeration | Har doim bir xil javob, opaque token |
| Oxirgi adminni yo‘qotish | “last admin” himoyasi |
| Frontend sessiyani bilmasligi | `AuthContext` + `/me/` + `401` interceptor |

---

## 11. Kelajakdagi takomillashtirishlar

1. **Email tasdiqlash** — ro‘yxatdan o‘tgach email verification.
2. **Tadbir eslatmalari** — Celery + email/SMS.
3. **Excel/CSV import-eksport** — tashkilotchilar uchun ommaviy ro‘yxat.
4. **Bir nechta check-in nuqtasi** — zonalar va statistikalar.
5. **Ruxsatlarni dinamik boshqarish** — admin UI orqali rol-permission
   matritsasi.
6. **Observability** — Prometheus metrikalar, Sentry, audit eksporti.
7. **API rate-limit’ni Redis’ga ko‘chirish** — ko‘p instansiyali deploy.
8. **Accessibility audit** — WCAG 2.1 AA.

---

## 12. Xulosa

Loyiha variant 22 talablarini to‘liq qamrab oladi:

- **Funksional**: tadbirlar katalogi, ro‘yxatdan o‘tish, QR chipta,
  ko‘ngilli check-in, tashkilotchi paneli, admin paneli, audit.
- **Majburiy ABAC**: tashkilotchi faqat o‘z tadbiri ishtirokchilarini
  ko‘radi; boshqa tadbir UUID’si bilan ham `403`.
- **Noyob funksiya**: HMAC bilan imzolangan QR chipta va faqat ko‘ngilli
  bajara oladigan check-in.
- **Xavfsizlik**: Argon2id, server-side sessiya + idle/absolute timeout,
  CSRF, 2FA, Google OIDC + PKCE, lockout, enumeration-siz reset,
  mass-assignment himoyasi, admin self-protection, hash-zanjirli audit.
- **Sifat**: 60 avtomatik test (T1–T12), Docker Compose, to‘liq hujjatlar
  va demo ssenariy.

Natijada o‘quv sharoitida ham, kichik real tadbirda ham ishlatish mumkin
bo‘lgan, xavfsizlik talablariga mos, yaxshi hujjatlashtirilgan tizim
yaratildi.
