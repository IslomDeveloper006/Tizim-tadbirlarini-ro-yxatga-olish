import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { ApiError, api } from "../api/client";
import { ErrorBanner } from "../components/ui";

export function LoginPage() {
  const { login, startGoogle } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await login(email.trim(), password);
      if (result.twofa_required) {
        navigate("/two-factor", { state: { from } });
      } else {
        navigate(from, { replace: true });
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification() {
    if (!email.trim()) return;
    setResendBusy(true);
    setNotice(null);
    try {
      const res = await api<{ detail: string }>("/api/auth/email/verify/resend/", {
        method: "POST",
        body: { email: email.trim().toLowerCase() },
      });
      setNotice(res.detail);
    } catch (err) {
      setError(err);
    } finally {
      setResendBusy(false);
    }
  }

  async function handleGoogle() {
    setGoogleBusy(true);
    setError(null);
    try {
      await startGoogle(from);
    } catch (err) {
      setError(err);
      setGoogleBusy(false);
    }
  }

  function fillDemo(demoEmail: string) {
    setEmail(demoEmail);
    setPassword("Ax-2402");
  }

  return (
    <div className="auth-page">
      <section className="auth-hero">
        <div className="brand brand-large">
          <span className="brand-mark">E</span>
          <span>
            <strong>EventPass</strong>
            <small>Tadbirlar platformasi</small>
          </span>
        </div>
        <h1>
          Tadbirlar, chiptalar va
          <br />
          <span className="accent">xavfsiz check-in</span>
        </h1>
        <p>
          Ishtirokchilar QR chipta oladi, tashkilotchilar faqat o‘z
          ishtirokchilarini ko‘radi, ko‘ngillilar check-in qiladi. Har bir muhim
          amal audit jurnaliga yoziladi.
        </p>
        <ul className="hero-points">
          <li>Session + CSRF, Argon2id parol xeshlash</li>
          <li>Google OAuth 2.0 (PKCE) va TOTP 2FA</li>
          <li>RBAC + ABAC ruxsat modeli</li>
          <li>Hash-zanjirli audit jurnali</li>
        </ul>
        <div className="hero-stat-row">
          <div>
            <strong>4</strong>
            <small>rol</small>
          </div>
          <div>
            <strong>12</strong>
            <small>xavfsizlik testi</small>
          </div>
          <div>
            <strong>100%</strong>
            <small>server tomonda tekshiruv</small>
          </div>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <header>
            <p className="eyebrow">Xush kelibsiz</p>
            <h2>Tizimga kirish</h2>
            <p className="muted">Email va parolingizni kiriting.</p>
          </header>

          {error ? <ErrorBanner error={error} /> : null}
          {notice ? (
            <div className="alert alert-success">
              <div className="alert-body">
                <strong>Yuborildi</strong>
                <p>{notice}</p>
              </div>
            </div>
          ) : null}

          {error instanceof ApiError && error.code === "email_not_verified" ? (
            <div className="form-stack" style={{ marginBottom: 12 }}>
              <button type="button" className="btn btn-ghost btn-block" onClick={resendVerification} disabled={resendBusy || !email.trim()}>
                {resendBusy ? "Yuborilmoqda..." : "Tasdiqlash xatini qayta yuborish"}
              </button>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="form-stack">
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                autoComplete="email"
                placeholder="ism@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Parol</span>
              <div className="input-with-action">
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="••••••••••"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? "Yashirish" : "Ko‘rsatish"}
                </button>
              </div>
            </label>
            <div className="form-row-between">
              <Link to="/reset-password" className="text-link">
                Parolni unutdingizmi?
              </Link>
            </div>
            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy ? "Kirilmoqda…" : "Kirish"}
            </button>
          </form>

          <div className="divider">
            <span>yoki</span>
          </div>

          <button
            type="button"
            className="btn btn-google btn-block"
            onClick={handleGoogle}
            disabled={googleBusy}
          >
            <GoogleMark />
            {googleBusy ? "Google’ga o‘tilmoqda…" : "Google bilan kirish"}
          </button>

          <p className="auth-switch">
            Akkauntingiz yo‘qmi? <Link to="/register">Ro‘yxatdan o‘tish</Link>
          </p>

          <details className="demo-box">
            <summary>Demo akkauntlar</summary>
            <div className="demo-grid">
              {[
                ["Admin", "admin@eventpass.uz"],
                ["Islom (Tashkilotchi)", "islom@gmail.com"],
                ["Elbek (Ko'ngilli)", "elbek@gmail.com"],
                ["Shahzod (Ishtirokchi)", "shahzod@gmail.com"],
              ].map(([label, demoEmail]) => (
                <button
                  type="button"
                  key={demoEmail}
                  className="demo-chip"
                  onClick={() => fillDemo(demoEmail)}
                >
                  <strong>{label}</strong>
                  <span>{demoEmail}</span>
                </button>
              ))}
            </div>
            <p className="muted small">Parol: Ax-2402</p>
          </details>
        </div>
      </section>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3Z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.7 0 5-.9 6.6-2.5l-3.2-2.5c-.9.6-2 1-3.4 1a6 6 0 0 1-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Z"
      />
      <path
        fill="#FBBC05"
        d="M6.4 13.9a6 6 0 0 1 0-3.8V7.5H3.1a10 10 0 0 0 0 9l3.3-2.6Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.9c1.5 0 2.8.5 3.9 1.5l2.9-2.9A10 10 0 0 0 3.1 7.5l3.3 2.6A6 6 0 0 1 12 5.9Z"
      />
    </svg>
  );
}
