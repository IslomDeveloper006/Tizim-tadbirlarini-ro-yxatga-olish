# Xavfsizlik testlari — T1…T12 matritsasi

Barcha testlar `config.settings_test` (xotiradagi SQLite, Argon2id) bilan
ishlaydi. Production sozlamalari va migratsiyalar PostgreSQL uchun.

```powershell
$env:DJANGO_SETTINGS_MODULE = "config.settings_test"
.\.venv\Scripts\python.exe backend\manage.py test accounts events audit -v 2
```

**Natija: 60 test, OK.** Quyidagi jadval talab qilingan T1–T12 ni aniq test
metodlariga bog‘laydi.

| № | Tekshiriladigan tahdid | Test(lar) | Kutilgan natija |
|---|---|---|---|
| **T1** | IDOR: boshqa foydalanuvchi obyektiga murojaat | `events.tests.RegistrationFlowTests.test_idor_cancel_other_users_registration`; `test_registration_detail_is_object_scoped`; `test_owner_can_fetch_registration_detail_without_list_truncation`; `EventAuthorizationTests.test_horizontal_privilege_escalation_on_event_update` | `404` (registratsiya egasi bo‘lmaganda) / `403` (tadbirni tahrirlash), ma’lumot o‘zgarmaydi; egasi o‘z chiptasini to‘g‘ridan-to‘g‘ri oladi |
| **T2** | ABAC buzilishi: tashkilotchi boshqa tadbir ishtirokchilarini ko‘rishi | `test_organizer_only_sees_own_event_participants_abac`; `test_volunteer_cannot_read_participants`; `test_draft_of_another_organizer_is_hidden` | O‘z tadbiri `200`, begona tadbir `403`, javobda begona email yo‘q |
| **T3** | Rol eskalatsiyasi / mass-assignment | `test_mass_assignment_cannot_escalate_role`; `test_organizer_creates_event_and_cannot_mass_assign_owner`; `test_participant_cannot_create_event`; `test_only_admin_can_list_users` | `organizer`/`roles` maydonlari e’tiborsiz; `403` |
| **T4** | Autentifikatsiyasiz kirish | `SessionSecurityTests.test_logout_invalidates_old_cookie`; `test_absolute_and_idle_timeouts_are_enforced`; `PasswordResetTests.test_reset_token_is_single_use_and_revokes_sessions`; `AdminPanelTests.test_blocking_revokes_sessions_and_prevents_login` | Eski/bekor qilingan cookie bilan `/api/auth/me/` → `401` |
| **T5** | CSRF himoyasi (login/register ham) | `accounts.tests_csrf.CsrfProtectionTests.test_login_without_csrf_token_is_rejected`; `test_authenticated_role_change_without_csrf_is_rejected` | `403`, sessiya yaratilmaydi, rol o‘zgarmaydi |
| **T6** | Brute-force / lockout | `RegistrationAndPasswordTests.test_bruteforce_locks_after_five_failures` | 4 xato → `401`, 5-xato → `429` + `Retry-After` |
| **T7** | Sessiya xavfsizligi: rotatsiya, idle/absolute timeout, revoke | `test_session_id_rotates_on_login`; `test_session_cookie_flags`; `test_absolute_and_idle_timeouts_are_enforced`; `test_logout_invalidates_old_cookie`; `test_logout_all_revokes_other_devices` | Login’da session ID yangilanadi; `HttpOnly`, `SameSite=Lax`; 30 daq idle / 12 soat absolute; logout barcha eski cookie’larni bekor qiladi |
| **T8** | Parol saqlash va siyosati | `test_register_hashes_argon2id_and_assigns_participant`; `test_password_policy_rejects_short_and_common_passwords` | Hash `argon2$argon2id$...`; qisqa/umumiy parol `400`; plaintext yo‘q |
| **T9** | 2FA: TOTP replay, backup kod, o‘chirish | `TwoFactorTests.test_totp_login_and_replay_protection`; `test_backup_code_is_single_use`; `test_disable_2fa_requires_password_and_code` | Bir kod ikki marta ishlamaydi (`401`); backup kod bir martalik; parolsiz/kodsiz o‘chirib bo‘lmaydi |
| **T10** | Google OIDC: PKCE, state, nonce, imzo, email | `GoogleOAuthTests.test_authorization_url_has_pkce_state_nonce_and_scopes`; `test_callback_rejects_missing_or_invalid_state`; `test_successful_google_callback_creates_session`; `test_verified_google_email_links_existing_account`; `test_unverified_email_cannot_link`; `test_fake_id_token_is_rejected`; `test_nonce_mismatch_is_rejected`; `test_redirect_is_fixed_to_frontend_origin` | `code_challenge`, `state`, `nonce`, `openid email profile`; soxta token/nonce rad; `email_verified=false` rad; redirect faqat `FRONTEND_URL` |
| **T11** | Parolni tiklash: bir martalik token, enumeration yo‘q | `test_reset_token_is_single_use_and_revokes_sessions`; `test_reset_request_does_not_reveal_unknown_email`; `test_expired_reset_token_is_rejected` | Token bir marta; barcha sessiyalar bekor; mavjud/mavjud emas emailga bir xil javob; muddati o‘tgan token `400` |
| **T12** | **Variant 22 ABAC qoidasini chetlab o‘tish urinishlari** | `events.tests.VariantRuleBypassTests` (9 test): `test_direct_uuid_and_query_parameter_spoofing_are_rejected`, `test_ownership_mass_assignment_on_update_is_rejected`, `test_create_with_spoofed_owner_still_uses_authenticated_user`, `test_own_registrations_list_does_not_leak_foreign_participants`, `test_full_admin_role_escalation_attempt_is_denied`, `test_checkin_by_another_organizer_is_rejected`, `test_forged_ticket_for_foreign_registration_is_rejected`, `test_cancel_foreign_registration_is_rejected`, `test_bypass_attempts_are_written_to_audit_log` | Begona tadbir UUID’si va `?organizer=`, `?event=`, `?role=admin` kabi parametrlar → `403`; `organizer`/`organizer_id` yuborish egani o‘zgartirmaydi; rol oshirish `403`; begona chipta bilan check-in `403`; soxta token `400`; begona registratsiyani bekor qilish `403`; ma’lumot sizmaydi, rad etishlar auditga yoziladi |

## Qo‘shimcha audit testlari

| Holat | Test | Natija |
|---|---|---|
| Metadata sanitizatsiyasi | `audit.tests.test_metadata_is_sanitized` | Parol/token jurnalga tushmaydi |
| Hash-zanjir buzilishi | `test_hash_chain_detects_tampering` | O‘zgartirilgan yozuv aniqlanadi |
| Faqat admin o‘qiydi | `test_audit_endpoint_is_admin_only_and_read_only` | Oddiy user `403`, PATCH/DELETE `405` |

## Noyob funksiya testlari (QR check-in)

| Holat | Test | Natija |
|---|---|---|
| Ko‘ngilli bir marta check-in qiladi | `CheckInTests.test_volunteer_can_check_in_once` | `200`, keyin `409 already_checked_in` |
| Tashkilotchi/ishtirokchi check-in qilolmaydi | `test_organizer_and_participant_cannot_check_in` | `403 volunteer_only` |
| Qalbaki token | `test_forged_ticket_is_rejected` | `400 invalid_ticket`, bazaga murojaat yo‘q |
| Bekor qilingan chipta | `test_cancelled_ticket_cannot_be_checked_in` | `409 cancelled` |
| Boshqa tadbir ishtirokchisi | `test_organizer_cannot_check_in_other_event_participant` | `403` |

## Qo‘shimcha himoyalar

- **Mass-assignment:** `EventCreateSerializer` faqat `title, description, venue,
  starts_at, ends_at, status, capacity` maydonlarini qabul qiladi;
  `ProfileUpdateSerializer` faqat `full_name`.
- **Oxirgi admin:** oxirgi `admin` rolini olib tashlash `400`.
- **O‘z-o‘zini bloklash/rol o‘zgartirish:** `403`.
- **Audit aktyori:** CSRF rad etilganda ham sessiya foydalanuvchisi aniqlanadi.
- **Xavfsizlik loglari:** `logs/security.log` (rotatsiya 5 MB × 5).

## Testlarni alohida guruhlab ishga tushirish

```powershell
# Faqat auth/2FA/sessiya/OAuth
python backend\manage.py test accounts -v 2

# Faqat ABAC/QR/check-in
python backend\manage.py test events -v 2

# Faqat audit
python backend\manage.py test audit -v 2
```

## Audit zanjirini qo‘lda tekshirish

```powershell
python backend\manage.py verify_audit_chain
```

`OK: N ta yozuv, hash-zanjir butun` yoki buzilgan yozuv raqami chiqadi.
