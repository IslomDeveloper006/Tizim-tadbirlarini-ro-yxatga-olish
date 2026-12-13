import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import {
  EmptyState,
  ErrorBanner,
  PageLoader,
  StatusBadge,
  formatDate,
} from "../components/ui";
import type { EventItem, Paginated } from "../types";

export function OrganizerEventsPage() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<Paginated<EventItem>>("/api/events/mine/?page_size=100");
      setEvents(data.results);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(event: EventItem) {
    if (
      !window.confirm(
        `"${event.title}" tadbirini o‘chirasizmi? Bu amalni qaytarib bo‘lmaydi.`,
      )
    ) {
      return;
    }
    try {
      await api(`/api/events/${event.id}/`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err);
    }
  }

  if (loading) return <PageLoader />;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Tashkilotchi paneli</p>
          <h1>Mening tadbirlarim</h1>
          <p className="muted">
            Faqat siz yaratgan tadbirlar. Har bir tadbir ishtirokchilari alohida
            ABAC tekshiruvi bilan himoyalangan.
          </p>
        </div>
        <Link to="/organizer/events/new" className="btn btn-primary">
          + Yangi tadbir
        </Link>
      </header>

      {error ? <ErrorBanner error={error} onRetry={load} /> : null}

      {events.length === 0 ? (
        <EmptyState
          icon="◈"
          title="Hali tadbiringiz yo‘q"
          description="Birinchi tadbirni yarating va ishtirokchilarni qabul qilishni boshlang."
          action={
            <Link to="/organizer/events/new" className="btn btn-primary">
              Tadbir yaratish
            </Link>
          }
        />
      ) : (
        <div className="panel table-panel">
          <table className="data-table">
            <thead>
              <tr>
                <th>Tadbir</th>
                <th>Holat</th>
                <th>Boshlanish</th>
                <th>Ishtirokchilar</th>
                <th className="align-right">Amallar</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id}>
                  <td>
                    <Link to={`/events/${event.id}`} className="table-title">
                      {event.title}
                    </Link>
                    <small className="muted block">{event.venue}</small>
                  </td>
                  <td>
                    <StatusBadge status={event.status} />
                  </td>
                  <td>{formatDate(event.starts_at)}</td>
                  <td>
                    <div className="mini-progress">
                      <span>
                        {event.participant_count}/{event.capacity}
                      </span>
                      <span className="mini-progress-track">
                        <span
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(
                                (event.participant_count / event.capacity) * 100,
                              ),
                            )}%`,
                          }}
                        />
                      </span>
                    </div>
                  </td>
                  <td>
                    <div className="table-actions">
                      <Link
                        to={`/organizer/events/${event.id}/participants`}
                        className="btn btn-ghost btn-sm"
                      >
                        Ishtirokchilar
                      </Link>
                      <Link
                        to={`/organizer/events/${event.id}/edit`}
                        className="btn btn-ghost btn-sm"
                      >
                        Tahrirlash
                      </Link>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => remove(event)}
                      >
                        O‘chirish
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
