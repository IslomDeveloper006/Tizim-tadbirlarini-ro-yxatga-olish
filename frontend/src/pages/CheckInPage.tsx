import { useCallback, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import { ErrorBanner, Notice, formatDate } from "../components/ui";
import { QrScanner } from "../components/QrScanner";
import type { CheckInResult } from "../types";

type HistoryEntry = {
  id: string;
  ok: boolean;
  title: string;
  detail: string;
  at: string;
};

export function CheckInPage() {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const submit = useCallback(async (rawToken: string) => {
    const value = rawToken.trim();
    if (!value) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setNotice(null);
    try {
      const data = await api<CheckInResult>("/api/checkin/", {
        method: "POST",
        body: { token: value },
      });
      setResult(data);
      setToken("");
      setHistory((prev) =>
        [
          {
            id: `${Date.now()}`,
            ok: true,
            title: data.participant_name,
            detail: `${data.event_title} · check-in bajarildi`,
            at: new Date().toISOString(),
          },
          ...prev,
        ].slice(0, 8),
      );
    } catch (err) {
      if (err instanceof ApiError) {
        const code = err.body?.code;
        if (code === "already_checked_in") {
          setNotice("Bu chipta allaqachon check-in qilingan.");
        } else if (code === "cancelled") {
          setNotice("Chipta bekor qilingan — check-in mumkin emas.");
        } else if (code === "invalid_ticket") {
          setNotice("QR token yaroqsiz yoki qalbakilashtirilgan.");
        } else if (code === "volunteer_only") {
          setNotice("Check-in faqat ko‘ngilli roli uchun.");
        }
      }
      setError(err);
      setHistory((prev) =>
        [
          {
            id: `${Date.now()}`,
            ok: false,
            title: value.slice(0, 28),
            detail: err instanceof Error ? err.message : "Xatolik",
            at: new Date().toISOString(),
          },
          ...prev,
        ].slice(0, 8),
      );
    } finally {
      setBusy(false);
    }
  }, []);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void submit(token);
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Ko‘ngilli paneli</p>
          <h1>QR check-in</h1>
          <p className="muted">
            Chiptani skanerlang yoki tokenni qo‘lda kiriting. Check-in bir marta
            bajariladi; takroriy urinish 409 qaytaradi.
          </p>
        </div>
        <span className="badge badge-admin">Faqat ko‘ngilli</span>
      </header>

      {error ? <ErrorBanner error={error} /> : null}
      {notice ? <Notice tone="warning">{notice}</Notice> : null}

      {result ? (
        <section className="checkin-success">
          <div className="checkin-check">✓</div>
          <div>
            <p className="eyebrow">Check-in muvaffaqiyatli</p>
            <h2>{result.participant_name}</h2>
            <p>{result.event_title}</p>
            <small className="muted">{formatDate(result.checked_in_at)}</small>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setResult(null)}
          >
            Keyingi
          </button>
        </section>
      ) : null}

      <div className="checkin-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Kamera skaneri</h2>
              <p className="muted">QR kod avtomatik o‘qiladi.</p>
            </div>
          </div>
          <QrScanner onDetected={(value) => void submit(value)} paused={busy} />
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Qo‘lda kiritish</h2>
              <p className="muted">Token format: EVT1.&lt;uuid&gt;.&lt;imzo&gt;</p>
            </div>
          </div>
          <form onSubmit={handleSubmit} className="form-stack">
            <label className="field">
              <span>Chipta tokeni</span>
              <textarea
                className="mono"
                rows={4}
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder="EVT1.xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.xxxx"
              />
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy || !token.trim()}>
              {busy ? "Tekshirilmoqda…" : "Check-in qilish"}
            </button>
          </form>

          <div className="scanner-note">
            <strong>Xavfsizlik</strong>
            <p>
              Token HMAC-SHA256 bilan imzolangan. Imzo noto‘g‘ri bo‘lsa, ma’lumotlar
              bazasiga murojaat ham qilinmaydi. Bekor qilingan yoki allaqachon
              check-in qilingan chipta qabul qilinmaydi.
            </p>
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>So‘nggi urinishlar</h2>
            <p className="muted">Faqat shu brauzer sessiyasida.</p>
          </div>
        </div>
        {history.length === 0 ? (
          <p className="muted">Hali skanerlash amalga oshirilmagan.</p>
        ) : (
          <ul className="scan-history">
            {history.map((entry) => (
              <li key={entry.id} className={entry.ok ? "ok" : "error"}>
                <span className="scan-dot">{entry.ok ? "✓" : "!"}</span>
                <div>
                  <strong>{entry.title}</strong>
                  <small>{entry.detail}</small>
                </div>
                <time>{new Date(entry.at).toLocaleTimeString("uz-UZ")}</time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
