import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { ErrorBanner } from "../components/ui";

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [status, setStatus] = useState<"idle" | "loading" | "ok" | "error">(
    token ? "loading" : "idle",
  );
  const [message, setMessage] = useState<string>("");
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      setStatus("loading");
      setError(null);
      try {
        const data = await api<{ detail: string }>("/api/auth/email/verify/", {
          method: "POST",
          body: { token },
        });
        if (cancelled) return;
        setMessage(data.detail || "Email tasdiqlandi.");
        setStatus("ok");
      } catch (err) {
        if (cancelled) return;
        setError(err);
        setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="auth-page auth-page-center">
      <section className="auth-panel auth-panel-full">
        <div className="auth-card">
          <header>
            <p className="eyebrow">Email tasdiqlash</p>
            <h2>Akkauntni faollashtirish</h2>
            <p className="muted">
              Ro'yxatdan o'tishni yakunlash uchun emailingiz tasdiqlanishi kerak.
            </p>
          </header>

          {!token ? (
            <div className="alert alert-info">
              <div className="alert-body">
                <strong>Tasdiqlash havolasi kerak</strong>
                <p>
                  Emailingizga yuborilgan havolani oching. Agar xat kelmagan bo'lsa,
                  login sahifasidan qayta yuborishni so'rashingiz mumkin.
                </p>
              </div>
            </div>
          ) : null}

          {status === "loading" ? (
            <div className="alert alert-info">
              <div className="alert-body">
                <strong>Tekshirilmoqda...</strong>
                <p>Tasdiqlash havolasi tekshirilmoqda.</p>
              </div>
            </div>
          ) : null}

          {status === "ok" ? (
            <div className="alert alert-success">
              <div className="alert-body">
                <strong>Email tasdiqlandi</strong>
                <p>{message}</p>
              </div>
            </div>
          ) : null}

          {status === "error" ? <ErrorBanner error={error} /> : null}

          <div className="form-actions" style={{ marginTop: 16 }}>
            <Link to="/login" className="btn btn-primary">
              Kirish sahifasiga o'tish
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
