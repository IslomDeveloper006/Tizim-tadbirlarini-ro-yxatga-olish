import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import {
  ErrorBanner,
  Notice,
  PageLoader,
  formatDate,
} from "../components/ui";
import type { SessionRecord } from "../types";

type SetupState = {
  secret: string;
  otpauth_uri: string;
  qr_data_uri: string;
};

export function SecurityPage() {
  const { user, refreshUser, logoutAll } = useAuth();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [fullName, setFullName] = useState(user?.full_name ?? "");
  const [profileBusy, setProfileBusy] = useState(false);

  const [setup, setSetup] = useState<SetupState | null>(null);
  const [setupCode, setSetupCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [twoFaBusy, setTwoFaBusy] = useState(false);

  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [regenPassword, setRegenPassword] = useState("");
  const [regenCode, setRegenCode] = useState("");

  const loadSessions = useCallback(async () => {
    const data = await api<SessionRecord[]>("/api/auth/sessions/");
    setSessions(data);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        await loadSessions();
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
      }
    })();
  }, [loadSessions]);

  useEffect(() => {
    setFullName(user?.full_name ?? "");
  }, [user?.full_name]);

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setProfileBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api("/api/auth/me/", {
        method: "PATCH",
        body: { full_name: fullName.trim() },
      });
      await refreshUser();
      setNotice("Profil yangilandi.");
    } catch (err) {
      setError(err);
    } finally {
      setProfileBusy(false);
    }
  }

  async function startSetup() {
    setTwoFaBusy(true);
    setError(null);
    setNotice(null);
    setBackupCodes([]);
    setSetupCode("");
    try {
      const data = await api<SetupState>("/api/auth/2fa/setup/", { method: "POST" });
      setSetup(data);
    } catch (err) {
      setError(err);
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function confirmSetup(event: FormEvent) {
    event.preventDefault();
    setTwoFaBusy(true);
    setError(null);
    try {
      const data = await api<{ enabled: boolean; backup_codes: string[] }>(
        "/api/auth/2fa/confirm/",
        { method: "POST", body: { code: setupCode.trim() } },
      );
      setBackupCodes(data.backup_codes);
      setSetup(null);
      setSetupCode("");
      await refreshUser();
      setNotice("2FA yoqildi. Zaxira kodlarni xavfsiz joyda saqlang.");
    } catch (err) {
      setError(err);
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function disableTwoFa(event: FormEvent) {
    event.preventDefault();
    if (!window.confirm("2FA ni o‘chirishni tasdiqlaysizmi?")) return;
    setTwoFaBusy(true);
    setError(null);
    try {
      await api("/api/auth/2fa/disable/", {
        method: "POST",
        body: { password: disablePassword, code: disableCode.trim() },
      });
      setDisablePassword("");
      setDisableCode("");
      await refreshUser();
      setNotice("2FA o‘chirildi.");
    } catch (err) {
      setError(err);
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function regenerateBackupCodes(event: FormEvent) {
    event.preventDefault();
    setTwoFaBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await api<{ backup_codes: string[] }>(
        "/api/auth/2fa/backup-codes/",
        {
          method: "POST",
          // Backend regeneratsiya faqat joriy TOTP kodini qabul qiladi.
          body: { password: regenPassword, code: regenCode.trim() },
        },
      );
      setBackupCodes(data.backup_codes);
      setRegenPassword("");
      setRegenCode("");
      setNotice("Yangi zaxira kodlar yaratildi. Eskilari bekor qilindi.");
    } catch (err) {
      setError(err);
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function revokeSession(id: number) {
    setError(null);
    try {
      await api(`/api/auth/sessions/${id}/revoke/`, { method: "POST" });
      await loadSessions();
    } catch (err) {
      setError(err);
    }
  }

  async function handleLogoutAll() {
    if (!window.confirm("Barcha qurilmalardan chiqasizmi?")) return;
    setError(null);
    setNotice(null);
    try {
      const result = await logoutAll();
      if (!result.ok) {
        setError("Barcha qurilmalardan chiqish bajarilmadi.");
        return;
      }
      if (typeof result.revoked === "number") {
        setNotice(`${result.revoked} ta sessiya bekor qilindi.`);
      }
      navigate("/login", { replace: true });
    } catch (err) {
      setError(err);
    }
  }

  if (loading) return <PageLoader />;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Profil</p>
          <h1>Xavfsizlik</h1>
          <p className="muted">
            Parol, ikki faktorli autentifikatsiya va faol sessiyalarni boshqaring.
          </p>
        </div>
      </header>

      {error ? <ErrorBanner error={error} /> : null}
      {notice ? <Notice tone="success">{notice}</Notice> : null}

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Profil</h2>
              <p className="muted">Faqat ismni o‘zgartirish mumkin.</p>
            </div>
          </div>
          <form onSubmit={saveProfile} className="form-stack">
            <label className="field">
              <span>To‘liq ism</span>
              <input
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                minLength={2}
                maxLength={150}
                required
              />
            </label>
            <label className="field">
              <span>Email</span>
              <input value={user?.email ?? ""} disabled />
            </label>
            <div className="inline-meta">
              <span className={`badge ${user?.google_linked ? "badge-success" : "badge-draft"}`}>
                {user?.google_linked ? "Google ulangan" : "Google ulanmagan"}
              </span>
              <span className={`badge ${user?.two_factor_enabled ? "badge-success" : "badge-draft"}`}>
                {user?.two_factor_enabled ? "2FA yoqilgan" : "2FA o‘chirilgan"}
              </span>
            </div>
            <button type="submit" className="btn btn-primary" disabled={profileBusy}>
              {profileBusy ? "Saqlanmoqda…" : "Profilni saqlash"}
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Ikki faktorli autentifikatsiya</h2>
              <p className="muted">TOTP + bir martalik zaxira kodlar.</p>
            </div>
            <span className={`badge ${user?.two_factor_enabled ? "badge-success" : "badge-draft"}`}>
              {user?.two_factor_enabled ? "Faol" : "O‘chirilgan"}
            </span>
          </div>

          {!user?.two_factor_enabled ? (
            <>
              {!setup ? (
                <div className="stack-gap">
                  <p className="muted">
                    Authenticator ilovasi (Google Authenticator, Authy, 1Password)
                    bilan himoyalang. TOTP sirri serverda shifrlangan holda saqlanadi.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={startSetup}
                    disabled={twoFaBusy}
                  >
                    {twoFaBusy ? "Tayyorlanmoqda…" : "2FA sozlashni boshlash"}
                  </button>
                </div>
              ) : (
                <div className="stack-gap">
                  <div className="qr-setup">
                    <img src={setup.qr_data_uri} alt="TOTP QR kodi" width={180} height={180} />
                    <div>
                      <p className="muted small">QR kodni ilovada skanerlang yoki sirni kiriting:</p>
                      <code className="mono secret-code">{setup.secret}</code>
                    </div>
                  </div>
                  <form onSubmit={confirmSetup} className="form-stack">
                    <label className="field">
                      <span>Tasdiqlash kodi</span>
                      <input
                        inputMode="numeric"
                        maxLength={6}
                        className="code-input"
                        value={setupCode}
                        onChange={(event) =>
                          setSetupCode(event.target.value.replace(/\D/g, ""))
                        }
                        placeholder="123456"
                        required
                      />
                    </label>
                    <button type="submit" className="btn btn-primary" disabled={twoFaBusy}>
                      {twoFaBusy ? "Tekshirilmoqda…" : "2FA ni yoqish"}
                    </button>
                  </form>
                </div>
              )}
            </>
          ) : (
            <div className="stack-gap">
              <form onSubmit={disableTwoFa} className="form-stack">
                <p className="muted">
                  O‘chirish uchun parol va joriy TOTP/zaxira kodini kiriting.
                </p>
                <label className="field">
                  <span>Parol</span>
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={disablePassword}
                    onChange={(event) => setDisablePassword(event.target.value)}
                    required
                  />
                </label>
                <label className="field">
                  <span>TOTP yoki zaxira kod</span>
                  <input
                    value={disableCode}
                    onChange={(event) => setDisableCode(event.target.value)}
                    placeholder="123456"
                    required
                  />
                </label>
                <button type="submit" className="btn btn-danger" disabled={twoFaBusy}>
                  {twoFaBusy ? "Tekshirilmoqda…" : "2FA ni o‘chirish"}
                </button>
              </form>

              <form onSubmit={regenerateBackupCodes} className="form-stack">
                <p className="muted">
                  Yangi zaxira kodlar uchun parol va{" "}
                  <strong>joriy TOTP kod</strong>ni kiriting. Zaxira kod bu
                  amalda qabul qilinmaydi.
                </p>
                <label className="field">
                  <span>Parol</span>
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={regenPassword}
                    onChange={(event) => setRegenPassword(event.target.value)}
                    required
                  />
                </label>
                <label className="field">
                  <span>Joriy TOTP kod</span>
                  <input
                    inputMode="numeric"
                    maxLength={6}
                    className="code-input"
                    value={regenCode}
                    onChange={(event) =>
                      setRegenCode(event.target.value.replace(/\D/g, ""))
                    }
                    placeholder="123456"
                    required
                  />
                </label>
                <button type="submit" className="btn btn-ghost" disabled={twoFaBusy}>
                  {twoFaBusy ? "Tekshirilmoqda…" : "Zaxira kodlarni yangilash"}
                </button>
              </form>
            </div>
          )}

          {backupCodes.length > 0 ? (
            <div className="backup-codes">
              <strong>Zaxira kodlar (bir marta ko‘rsatiladi)</strong>
              <div className="backup-grid">
                {backupCodes.map((code) => (
                  <code key={code}>{code}</code>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  void navigator.clipboard.writeText(backupCodes.join("\n"));
                  setNotice("Zaxira kodlar nusxalandi.");
                }}
              >
                Hammasini nusxalash
              </button>
            </div>
          ) : null}
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Faol sessiyalar</h2>
            <p className="muted">Serverda saqlanadigan sessiyalar; istalganini bekor qiling.</p>
          </div>
          <button type="button" className="btn btn-danger btn-sm" onClick={handleLogoutAll}>
            Barcha qurilmalardan chiqish
          </button>
        </div>
        <div className="table-panel">
          <table className="data-table">
            <thead>
              <tr>
                <th>Qurilma / IP</th>
                <th>Yaratilgan</th>
                <th>Oxirgi faollik</th>
                <th>Idle tugaydi</th>
                <th className="align-right">Amal</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id}>
                  <td>
                    <strong>{session.ip ?? "Noma’lum IP"}</strong>
                    <small className="muted block">{session.user_agent || "—"}</small>
                  </td>
                  <td>{formatDate(session.created_at)}</td>
                  <td>{formatDate(session.last_seen_at)}</td>
                  <td>{formatDate(session.idle_expires_at)}</td>
                  <td className="align-right">
                    {session.current ? (
                      <span className="badge badge-success">Joriy</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => revokeSession(session.id)}
                      >
                        Bekor qilish
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
