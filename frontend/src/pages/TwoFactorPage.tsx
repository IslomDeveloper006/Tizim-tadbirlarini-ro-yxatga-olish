import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { ErrorBanner } from "../components/ui";

export function TwoFactorPage() {
  const { verifyTwoFactor } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const [method, setMethod] = useState<"totp" | "backup">("totp");
  const [code, setCode] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await verifyTwoFactor(code.trim(), method);
      navigate(from, { replace: true });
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
            <p className="eyebrow">Ikkinchi qadam</p>
            <h2>Ikki faktorli tasdiqlash</h2>
            <p className="muted">
              Authenticator ilovangizdagi 6 xonali kodni yoki zaxira kodni
              kiriting.
            </p>
          </header>

          {error ? <ErrorBanner error={error} /> : null}

          <div className="segmented">
            <button
              type="button"
              className={method === "totp" ? "active" : ""}
              onClick={() => setMethod("totp")}
            >
              TOTP kod
            </button>
            <button
              type="button"
              className={method === "backup" ? "active" : ""}
              onClick={() => setMethod("backup")}
            >
              Zaxira kod
            </button>
          </div>

          <form onSubmit={handleSubmit} className="form-stack">
            <label className="field">
              <span>{method === "totp" ? "6 xonali kod" : "Zaxira kod"}</span>
              <input
                inputMode={method === "totp" ? "numeric" : "text"}
                autoComplete="one-time-code"
                maxLength={method === "totp" ? 6 : 20}
                value={code}
                onChange={(event) =>
                  setCode(
                    method === "totp"
                      ? event.target.value.replace(/\D/g, "")
                      : event.target.value,
                  )
                }
                placeholder={method === "totp" ? "123456" : "AB12-CD34"}
                className="code-input"
                autoFocus
                required
              />
            </label>
            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy ? "Tekshirilmoqda…" : "Tasdiqlash"}
            </button>
          </form>

          <p className="auth-switch">
            <Link to="/login">Kirish sahifasiga qaytish</Link>
          </p>
        </div>
      </section>
    </div>
  );
}
