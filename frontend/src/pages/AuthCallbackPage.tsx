import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { Spinner } from "../components/ui";

const REASONS: Record<string, string> = {
  state_invalid: "OAuth state tekshiruvi muvaffaqiyatsiz. Qaytadan urinib ko‘ring.",
  auth_failed: "Google autentifikatsiyasi bajarilmadi.",
  access_denied: "Google ruxsat so‘rovini rad etdingiz.",
  email_unverified: "Google email tasdiqlanmagan. Boshqa akkaunt bilan urinib ko‘ring.",
  account_conflict: "Bu Google akkaunt boshqa foydalanuvchiga bog‘langan.",
  account_blocked: "Akkaunt bloklangan.",
  not_configured: "Google OAuth serverda sozlanmagan.",
};

export function AuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const [message, setMessage] = useState("Google javobi tekshirilmoqda…");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const oauth = params.get("oauth");
    const reason = params.get("reason") ?? "";

    if (oauth === "2fa_required") {
      navigate("/two-factor", { replace: true });
      return;
    }
    if (oauth === "success") {
      setMessage("Sessiya yaratilmoqda…");
      void refreshUser().then((user) => {
        if (user) navigate("/", { replace: true });
        else {
          setError("Sessiya yaratilmadi. Qaytadan kiring.");
        }
      });
      return;
    }
    setError(REASONS[reason] ?? "Google orqali kirish bajarilmadi.");
  }, [navigate, params, refreshUser]);

  return (
    <div className="auth-page auth-page-center">
      <section className="auth-panel auth-panel-full">
        <div className="auth-card auth-card-narrow">
          <div className="callback-status">
            {error ? (
              <>
                <div className="callback-icon error">!</div>
                <h2>Kirish bajarilmadi</h2>
                <p className="muted">{error}</p>
                <Link to="/login" className="btn btn-primary">
                  Kirish sahifasiga qaytish
                </Link>
              </>
            ) : (
              <>
                <Spinner label={message} />
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
