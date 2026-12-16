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

const PAGE_SIZE = 100;

export function OrganizerEventsPage() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async (active?: { current: boolean }) => {
    const isActive = () => !active || active.current;
    setLoading(true);
    setError(null);
    try {
      const data = await api<Paginated<EventItem>>(`/api/events/mine/?page=1&page_size=${PAGE_SIZE}`);
      if (!isActive()) return;
      setEvents(data.results);
      setTotalCount(data.count);
      setHasMore(Boolean(data.next));
    } catch (err) {
      if (isActive()) setError(err);
    } finally {
      if (isActive()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const active = { current: true };
    void load(active);
    return () => {
      active.current = false;
    };
  }, [load]);

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      let nextPage = Math.max(2, Math.floor(events.length / PAGE_SIZE) + 1);
      const collected = [...events];
      let next: string | null = "next";
      while (next) {
        const data: Paginated<EventItem> = await api<Paginated<EventItem>>(`/api/events/mine/?page=${nextPage}&page_size=${PAGE_SIZE}`);
        const existing = new Set(collected.map((e) => e.id));
        for (const item of data.results) {
          if (!existing.has(item.id)) collected.push(item);
        }
        setEvents([...collected]);
        setTotalCount(data.count);
        next = data.next;
        nextPage += 1;
        if (!data.next || data.results.length === 0) break;
      }
      setHasMore(false);
    } catch (err) {
      setError(err);
    } finally {
      setLoadingMore(false);
    }
  }

  async function remove(event: EventItem) {
    if (
      !window.confirm(
        `"${event.title}" tadbirini o'chirasizmi? Bu amalni qaytarib bo'lmaydi.`,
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

  const partial = hasMore && totalCount > events.length;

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

      {error ? <ErrorBanner error={error} onRetry={() => void load()} /> : null}

      {partial ? (
        <div className="alert alert-info">
          <div className="alert-body">
            <strong>Qisman yuklangan</strong>
            <p>Serverda {totalCount} ta tadbir bor, hozir {events.length} tasi ko'rsatilmoqda.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? "Yuklanmoqda..." : "Hammasini yuklash"}
          </button>
        </div>
      ) : null}

      {events.length === 0 ? (
        <EmptyState
          icon="[]"
          title="Hali tadbiringiz yo'q"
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
                        O'chirish
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pagination-single">
            Ko'rsatilmoqda: <strong>{events.length}</strong> / jami <strong>{totalCount}</strong>
          </p>
        </div>
      )}
    </div>
  );
}
