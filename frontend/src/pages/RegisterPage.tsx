import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { ApiError, api } from "../api/client";
import { ErrorBanner } from "../components/ui";

export function RegisterPage() {
  const { register } = useAuth();
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    password: "",
    password_confirm: "",
  });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [doneEmail, setDoneEmail] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  function update(key: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await register({
        full_name: form.full_name.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        password_confirm: form.password_confirm,
      });
      setDoneEmail(form.email.trim().toLowerCase());
      setMessage(res.detail || "Tasdiqlash havolasi emailingizga yuborildi.");
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (!doneEmail) return;
    setResendBusy(true);
    setError(null);
    try {
      const res = await api<{ detail: string }>("/api/auth/email/verify/resend/", {
        method: "POST",
        body: { email: doneEmail },
      });
      setMessage(res.detail);
    } catch (err) {
      setError(err);
    } finally {
      setResendBusy(false);
    }
  }

  const passwordChecks = [
    { ok: form.password.length >= 10, label: "kamida 10 belgi" },
    { ok: /[A-Za-z]/.test(form.password), label: "harf" },
    { ok: /\d/.test(form.password), label: "raqam" },
    { ok: /[^A-Za-z0-9]/.test(form.password), label: "maxsus belgi" },
  ];

  return (
    <div className="auth-page">
      <section className="auth-hero auth-hero-compact">
        <div className="brand brand-large">
          <span className="brand-mark">E</span>
          <span>
            <strong>EventPass</strong>
            <small>Tadbirlar platformasi</small>
          </span>
        </div>
        <h1>
          Bir necha daqiqada
          <br />
          <span className="accent">ro'yxatdan o'ting</span>
        </h1>
        <p>
          Ishtirokchi sifatida tadbirlarni toping, ro'yxatdan o'ting va QR
          chiptangizni oling. Parol Argon2id bilan xeshlanadi.
        </p>
        <ul className="hero-points">
          <li>Kuchli parol talablari</li>
          <li>Haqiqiy email tasdiqlash</li>
          <li>2FA va Google akkauntni ulash</li>
        </ul>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <header>
            <p className="eyebrow">Yangi akkaunt</p>
            <h2>Ro'yxatdan o'tish</h2>
            <p className="muted">
              Standart rol — <strong>Ishtirokchi</strong>. Email tasdiqlangandan keyin kirish mumkin.
            </p>
          </header>

          {error ? <ErrorBanner error={error} /> : null}
          {doneEmail ? (
            <div className="alert alert-success">
              <div className="alert-body">
                <strong>Tasdiqlash xati yuborildi</strong>
                <p>
                  {message || "Emailingizga tasdiqlash havolasi yuborildi."}{" "}
                  <strong>{doneEmail}</strong>
                </p>
                <p className="muted small" style={{ marginTop: 8 }}>
                  Soxta/noto'g'ri email bilan kirib bo'lmaydi — avval shu emaildagi havola ochilishi kerak.
                </p>
              </div>
            </div>
          ) : null}

          {!doneEmail ? (
            <form onSubmit={handleSubmit} className="form-stack">
              <label className="field">
                <span>To'liq ism</span>
                <input
                  value={form.full_name}
                  onChange={(event) => update("full_name", event.target.value)}
                  minLength={2}
                  maxLength={150}
                  placeholder="Ism Familiya"
                  required
                />
              </label>
              <label className="field">
                <span>Email</span>
                <input
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={(event) => update("email", event.target.value)}
                  placeholder="ism@example.com"
                  required
                />
              </label>
              <label className="field">
                <span>Parol</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => update("password", event.target.value)}
                  placeholder="Kamida 10 belgi"
                  required
                />
              </label>
              <div className="password-checks">
                {passwordChecks.map((check) => (
                  <span key={check.label} className={check.ok ? "ok" : ""}>
                    {check.ok ? "✓" : "•"} {check.label}
                  </span>
                ))}
              </div>
              <label className="field">
                <span>Parolni tasdiqlang</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={form.password_confirm}
                  onChange={(event) => update("password_confirm", event.target.value)}
                  placeholder="Parolni qayta kiriting"
                  required
                />
              </label>
              {form.password_confirm && form.password !== form.password_confirm ? (
                <p className="field-error">Parollar mos emas.</p>
              ) : null}
              <button
                type="submit"
                className="btn btn-primary btn-block"
                disabled={busy || doneEmail !== null}
              >
                {busy ? "Yuborilmoqda..." : "Akkaunt yaratish"}
              </button>
            </form>
          ) : (
            <div className="form-stack">
              <button type="button" className="btn btn-ghost btn-block" onClick={resend} disabled={resendBusy}>
                {resendBusy ? "Yuborilmoqda..." : "Tasdiqlash xatini qayta yuborish"}
              </button>
              <Link to="/login" className="btn btn-primary btn-block">
                Kirish sahifasiga o'tish
              </Link>
            </div>
          )}

          <p className="auth-switch">
            Akkauntingiz bormi? <Link to="/login">Kirish</Link>
          </p>
        </div>
      </section>
    </div>
  );
}

export { ApiError };
