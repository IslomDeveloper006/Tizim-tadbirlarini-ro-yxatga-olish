import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { ErrorBanner } from "../components/ui";

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function requestReset(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const data = await api<{ detail: string }>("/api/auth/password-reset/request/", {
        method: "POST",
        body: { email: email.trim() },
      });
      setMessage(data.detail);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function confirmReset(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const data = await api<{ detail: string }>("/api/auth/password-reset/confirm/", {
        method: "POST",
        body: {
          token,
          new_password: password,
          new_password_confirm: confirm,
        },
      });
      setMessage(data.detail);
      window.setTimeout(() => navigate("/login"), 1500);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page auth-page-center">
      <section className="auth-panel auth-panel-full">
        <div className="auth-card">
          <header>
            <p className="eyebrow">Parolni tiklash</p>
            <h2>{token ? "Yangi parol" : "Tiklash havolasi"}</h2>
            <p className="muted">
              {token
                ? "Yangi parol kamida 10 belgi, harf, raqam va maxsus belgidan iborat bo‘lsin."
                : "Email manzilingizni kiriting. Akkaunt mavjud bo‘lsa, 15 daqiqa amal qiladigan havola yuboriladi."}
            </p>
          </header>

          {error ? <ErrorBanner error={error} /> : null}
          {message ? (
            <div className="alert alert-success">
              <div className="alert-body">
                <strong>Bajarildi</strong>
                <p>{message}</p>
              </div>
            </div>
          ) : null}

          {token ? (
            <form onSubmit={confirmReset} className="form-stack">
              <label className="field">
                <span>Yangi parol</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Yangi parolni tasdiqlang</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  required
                />
              </label>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? "Saqlanmoqda…" : "Parolni yangilash"}
              </button>
            </form>
          ) : (
            <form onSubmit={requestReset} className="form-stack">
              <label className="field">
                <span>Email</span>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="ism@example.com"
                  required
                />
              </label>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? "Yuborilmoqda…" : "Havola yuborish"}
              </button>
            </form>
          )}

          <p className="auth-switch">
            <Link to="/login">Kirish sahifasiga qaytish</Link>
          </p>
        </div>
      </section>
    </div>
  );
}
