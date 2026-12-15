# Demo video ssenariysi (6–8 daqiqa)

Tavsiya: 1920×1080, brauzer 100% zoom, konsol yopiq, `npm run build` qilingan
production rejim (`docker compose up` yoki `runserver` + `vite preview`).
Videoni 2 qismga bo‘lish mumkin: **asosiy oqim** va **xavfsizlik isbotlari**.

## Tayyorgarlik (kadr ortida)

1. `.env` tayyor, `python manage.py migrate && python manage.py seed_demo`.
2. Brauzerda 4 ta profil/inkognito oyna:
   - Ishtirokchi (`participant@eventpass.uz`)
   - Ko‘ngilli (`volunteer@eventpass.uz`)
   - Tashkilotchi (`organizer@eventpass.uz`)
   - Administrator (`admin@eventpass.uz`)
3. Parol: `DemoPass!2026`.
4. Eslatma: 2FA demo uchun authenticator ilovasi (Google Authenticator) ochiq.

---

## 0:00–0:30 — Kirish

**Kadr:** bosh sahifa (login).

**Ovoz/ekran matni:**

> “Bu EventPass — variant 22, tadbirlarni ro‘yxatga olish tizimi. Backend
> Django REST Framework, bazasi PostgreSQL, frontend React. Autentifikatsiya
> to‘liq o‘z kodimizda: session, CSRF, Argon2id, TOTP 2FA va Google OIDC.”

Ko‘rsatish: login sahifasidagi rolga mos demo akkauntlar va xavfsizlik
xususiyatlari ro‘yxati.

---

## 0:30–1:40 — Ishtirokchi: tadbir va QR chipta

**Profil:** participant.

1. “Tadbirlar” bo‘limiga o‘tish. Filtr va qidiruvni ko‘rsatish.
2. “Yoshlar innovatsiya forumi” kartasini ochish.
3. **Ro‘yxatdan o‘tish** tugmasini bosish.
4. “QR chiptani ko‘rsatish” → QR va `EVT1....` token paydo bo‘ladi.
5. “Mening chiptalarim” bo‘limida chipta kartasini ko‘rsatish.

**Matn:**

> “Chipta tokeni HMAC-SHA256 bilan imzolangan va bazada saqlanmaydi. Token
> o‘zgartirilsa, imzo mos kelmaydi va check-in rad etiladi.”

---

## 1:40–2:40 — Ko‘ngilli: check-in

**Profil:** volunteer.

1. Chap menyuda **QR check-in** (faqat ko‘ngillida ko‘rinadi).
2. Kamerani yoqish yoki tokenni qo‘lda kiritish.
3. Ishtirokchi chiptasidagi tokenni nusxalab, “Check-in qilish”.
4. Muvaffaqiyat ekrani: ishtirokchi ismi, tadbir nomi, vaqt.
5. Xuddi shu tokenni qayta yuborish → **“allaqachon check-in qilingan” (409)**.
6. Soxta token kiritish (`EVT1.xxx.yyy`) → **“yaroqsiz token”**.

**Matn:**

> “Check-in faqat ko‘ngilli roli uchun. Takroriy check-in va qalbaki token
> server tomonda rad etiladi, urinishlar auditga yoziladi.”

---

## 2:40–3:50 — Tashkilotchi: ABAC

**Profil:** organizer.

1. “Mening tadbirlarim” → tadbir → “Ishtirokchilar ro‘yxati”.
2. Jadvalda faqat o‘z tadbiri ishtirokchilari: ism, email, holat, check-in.
3. CSV eksportni ko‘rsatish (ixtiyoriy).
4. **ABAC isboti:** brauzer konsolida yoki Swagger’da:
   `GET /api/events/<organizer2_tadbir_uuid>/registrations/`
   → **403**.
5. Tushuntirish: “Tadbir UUID’sini bilish yetarli emas — server
   `event.organizer_id == user.id` shartini tekshiradi.”

**Matn:**

> “Bu majburiy ABAC qoidasi: tashkilotchi faqat o‘zi yaratgan tadbir
> ishtirokchilarini ko‘radi. Administrator — yagona texnik istisno.”

---

## 3:50–5:00 — Administrator: rollar, bloklash, audit

**Profil:** admin.

1. “Foydalanuvchilar” bo‘limi: qidiruv, rol filtri, sessiyalar soni.
2. Bir ishtirokchiga “Rollar” → `organizer` qo‘shish → saqlash.
3. O‘z qatorida “Rollar” va “Bloklash” tugmalari **o‘chirilgan** (self-protection).
4. “Audit jurnali” → `auth.login`, `checkin.performed`, `access.denied`
   yozuvlarini ko‘rsatish.
5. **“Hash-zanjirni tekshirish”** → “Zanjir butun”.
6. Metadata ochish: parol/token kabi sirlar yo‘qligini ko‘rsatish.

**Matn:**

> “Audit append-only. Har bir yozuv oldingi yozuv hash’ini o‘z ichiga oladi.
> Yozuv o‘zgartirilsa yoki o‘chirilsa, `verify_chain` buni aniqlaydi.”

---

## 5:00–6:10 — 2FA va sessiya

**Profil:** admin yoki participant.

1. “Xavfsizlik” → “2FA sozlashni boshlash”.
2. QR’ni authenticator ilovada skanerlash, 6 xonali kodni kiritish.
3. Zaxira kodlar ko‘rsatiladi (bir marta).
4. Chiqish → qayta login → TOTP talab qilinadi.
5. TOTP kiritish → kirish.
6. “Faol sessiyalar” jadvalida qurilma/IP ko‘rinadi; boshqa sessiyani bekor
   qilish. “Barcha qurilmalardan chiqish” tugmasi.

**Matn:**

> “Sessiya serverda saqlanadi: 30 daqiqa idle va 12 soat absolute timeout.
> Logout yoki parol o‘zgarganda barcha sessiyalar bekor qilinadi.”

---

## 6:10–7:00 — Google OAuth (agar sozlangan bo‘lsa)

1. Chiqish → “Google bilan kirish”.
2. Google rozilik ekranida `openid email profile` scope ko‘rinadi.
3. Qaytish → sessiya yaratiladi.
4. Sozlama bo‘lmasa, `503 not_configured` va tushuntirish ko‘rsatiladi.

**Matn:**

> “Authorization Code + PKCE (S256), state va nonce tekshiriladi. `id_token`
> JWKS orqali serverda tekshiriladi: imzo, `iss`, `aud`, `exp`, `nonce`,
> `email_verified`.”

---

## 7:00–7:40 — Testlar va yakun

Terminalda:

```powershell
$env:DJANGO_SETTINGS_MODULE = "config.settings_test"
.\.venv\Scripts\python.exe backend\manage.py test accounts events audit -v 1
```

Natija: `Ran 57 tests ... OK`.

**Yakuniy matn:**

> “57 avtomatik test T1–T12 talablarini qamraydi: IDOR, ABAC, CSRF,
> brute-force, sessiya, parol, 2FA, OAuth, reset va audit. Loyiha Docker
> Compose bilan PostgreSQL’da ishga tushadi. README va hisobot repoda.”

---

## Rejissyorlik eslatmalari

- Har bir rolni alohida incognito oynada oching — session cookie aralashmasin.
- `docker compose up` bilan bitta origin (`:8000`) ishlatilsa, CORS/CSRF
  muammolari kamayadi.
- 2FA’ni video oldidan bir marta sinab ko‘ring; TOTP vaqti 30 soniya.
- Audit sahifasida oldindan bir nechta qiziqarli yozuvlar bo‘lishi uchun
  login/check-in/403 urinishlarini oldindan bajaring.
- Ekran yozuvida parol va tokenlarni to‘liq ko‘rsatish shart emas; demo
  ma’lumotlar uchun ruxsat bor.
