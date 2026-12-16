import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import {
  ErrorBanner,
  Notice,
  PageLoader,
  StatusBadge,
  formatDate,
} from "../components/ui";
import { TicketQr } from "../components/TicketQr";
import type { EventItem, Registration } from "../types";

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, can } = useAuth();
  const [event, setEvent] = useState<EventItem | null>(null);
  const [registration, setRegistration] = useState<Registration | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api<EventItem>(`/api/events/${id}/`);
      setEvent(data);
      if (data.my_registration_id) {
        try {
          const reg = await api<Registration>(`/api/registrations/${data.my_registration_id}/`);
          setRegistration(reg);
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) {
            setRegistration(null);
          } else {
            throw err;
          }
        }
      } else {
        setRegistration(null);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleRegister() {
    if (!id) return;
    setBusy(true);
    setActionError(null);
    try {
      const data = await api<Registration>(`/api/events/${id}/register/`, {
        method: "POST",
      });
      setRegistration(data);
      setRevealed(true);
      await load();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!registration) return;
    if (!window.confirm("Chiptani bekor qilishni tasdiqlaysizmi?")) return;
    setBusy(true);
    setActionError(null);
    try {
      await api(`/api/registrations/${registration.id}/cancel/`, { method: "POST" });
      setRegistration(null);
      setRevealed(false);
      await load();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <PageLoader />;
  if (error || !event) {
    return (
      <div className="page">
        <ErrorBanner error={error ?? "Tadbir topilmadi."} onRetry={() => void load()} />
        <Link to="/events" className="btn btn-ghost">
          ← Tadbirlarga qaytish
        </Link>
      </div>
    );
  }

  const activeRegistration =
    registration && (registration.status === "registered" || registration.status === "checked_in")
      ? registration
      : null;
  const hasActiveRegistration =
    activeRegistration !== null ||
    event.my_registration_status === "registered" ||
    event.my_registration_status === "checked_in";
  const isOwnEvent = user?.id !== undefined && String(user.id) === String(event.organizer_id);
  const canRegister =
    event.status === "published" &&
    !event.is_full &&
    new Date(event.starts_at).getTime() > Date.now() &&
    !hasActiveRegistration &&
    !isOwnEvent &&
    can("registration.create");

  return (
    <div className="page">
      <div className="breadcrumbs">
        <Link to="/events">Tadbirlar</Link>
        <span>/</span>
        <span>{event.title}</span>
      </div>

      {actionError ? <ErrorBanner error={actionError} /> : null}

      <section className="event-hero">
        <div className="event-hero-main">
          <div className="event-hero-badges">
            <StatusBadge status={event.status} />
            {event.can_manage ? <span className="badge badge-admin">Sizning tadbiringiz</span> : null}
            {event.is_full ? <span className="badge badge-cancelled">To‘lgan</span> : null}
          </div>
          <h1>{event.title}</h1>
          <p className="event-hero-desc">
            {event.description || "Tavsif kiritilmagan."}
          </p>
          <dl className="event-facts">
            <div>
              <dt>Qachon</dt>
              <dd>
                {formatDate(event.starts_at)} — {formatDate(event.ends_at)}
              </dd>
            </div>
            <div>
              <dt>Qayerda</dt>
              <dd>{event.venue}</dd>
            </div>
            <div>
              <dt>Tashkilotchi</dt>
              <dd>{event.organizer_name}</dd>
            </div>
            <div>
              <dt>Sig‘im</dt>
              <dd>
                {event.participant_count} / {event.capacity} ishtirokchi
              </dd>
            </div>
          </dl>
          <div className="capacity-bar large" aria-hidden="true">
            <span
              style={{
                width: `${Math.min(
                  100,
                  Math.round((event.participant_count / event.capacity) * 100),
                )}%`,
              }}
            />
          </div>
        </div>

        <aside className="event-side">
          {activeRegistration ? (
            <div className="ticket-preview">
              <p className="eyebrow">Sizning chiptangiz</p>
              <StatusBadge status={activeRegistration.status} />
              <h3>{activeRegistration.event_title}</h3>
              <p className="muted">
                {activeRegistration.status === "checked_in"
                  ? `Check-in: ${formatDate(activeRegistration.checked_in_at)}`
                  : "Tadbir kirishida QR kodni ko‘rsating."}
              </p>
              {revealed || activeRegistration.status === "checked_in" ? (
                <TicketQr token={activeRegistration.ticket_token} />
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={() => setRevealed(true)}
                >
                  QR chiptani ko‘rsatish
                </button>
              )}
              <div className="ticket-actions">
                <Link to="/tickets" className="btn btn-ghost btn-sm">
                  Chiptalarim
                </Link>
                {activeRegistration.status === "registered" ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={handleCancel}
                    disabled={busy}
                  >
                    Bekor qilish
                  </button>
                ) : null}
              </div>
            </div>
          ) : event.can_manage ? (
            <div className="side-card">
              <p className="eyebrow">Tashkilotchi paneli</p>
              <h3>Ishtirokchilarni boshqarish</h3>
              <p className="muted">
                Faqat shu tadbir ishtirokchilarini ko‘rishingiz mumkin (ABAC).
              </p>
              <Link
                to={`/organizer/events/${event.id}/participants`}
                className="btn btn-primary btn-block"
              >
                Ishtirokchilar ro‘yxati
              </Link>
              <Link
                to={`/organizer/events/${event.id}/edit`}
                className="btn btn-ghost btn-block"
              >
                Tadbirni tahrirlash
              </Link>
            </div>
          ) : (
            <div className="side-card">
              <p className="eyebrow">Ro‘yxatdan o‘tish</p>
              <h3>{event.is_full ? "Joylar tugagan" : "Joyingizni band qiling"}</h3>
              <p className="muted">
                {event.status !== "published"
                  ? "Tadbir hali e’lon qilinmagan."
                  : new Date(event.starts_at).getTime() <= Date.now()
                    ? "Tadbir boshlangan, ro‘yxatdan o‘tish yopilgan."
                    : "Ro‘yxatdan o‘tgach QR chipta yaratiladi."}
              </p>
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={handleRegister}
                disabled={!canRegister || busy}
              >
                {busy ? "Ro‘yxatdan o‘tilmoqda…" : "Ro‘yxatdan o‘tish"}
              </button>
              {isOwnEvent ? (
                <Notice tone="info">
                  O‘z tadbiringizga ishtirokchi sifatida yozila olmaysiz.
                </Notice>
              ) : null}
            </div>
          )}

          <div className="side-card subtle">
            <h3>Tadbir ID</h3>
            <code className="mono">{event.id}</code>
            <p className="muted small">
              Chipta tokeni HMAC bilan imzolangan; oddiy UUID ni qo‘lda o‘zgartirib
              bo‘lmaydi.
            </p>
          </div>
        </aside>
      </section>

      {user && event.can_manage ? (
        <button
          type="button"
          className="text-link"
          onClick={() => navigate(`/organizer/events/${event.id}/participants`)}
        >
          Ishtirokchilar ro‘yxatiga o‘tish →
        </button>
      ) : null}
    </div>
  );
}
