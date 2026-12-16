import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import {
  EmptyState,
  ErrorBanner,
  PageLoader,
  StatusBadge,
  formatDate,
} from "../components/ui";
import type { EventItem, Paginated } from "../types";

const PAGE_SIZE = 100;

export function EventsPage() {
  const { hasRole, user } = useAuth();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [scope, setScope] = useState<"all" | "mine">("all");
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");

  const load = useCallback(async (active?: { current: boolean }) => {
    const isActive = () => !active || active.current;
    setLoading(true);
    setError(null);
    try {
      const base = scope === "mine" ? "/api/events/mine/" : "/api/events/";
      const data = await api<Paginated<EventItem>>(`${base}?page=1&page_size=${PAGE_SIZE}`);
      if (!isActive()) return;
      setEvents(data.results);
      setTotalCount(data.count);
      setHasMore(Boolean(data.next));
    } catch (err) {
      if (isActive()) setError(err);
    } finally {
      if (isActive()) setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    const active = { current: true };
    setHasMore(false);
    setLoadingMore(false);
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
      const base = scope === "mine" ? "/api/events/mine/" : "/api/events/";
      let nextPage = Math.floor(events.length / PAGE_SIZE) + 1;
      const collected = [...events];
      // Load remaining pages sequentially; server caps page_size at 100.
      let next: string | null = "next";
      // We already loaded page 1; start from page 2 based on current results.
      nextPage = Math.max(2, nextPage);
      while (next) {
        const data: Paginated<EventItem> = await api<Paginated<EventItem>>(`${base}?page=${nextPage}&page_size=${PAGE_SIZE}`);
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

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return events.filter((event) => {
      if (status !== "all" && event.status !== status) return false;
      if (!needle) return true;
      return (
        event.title.toLowerCase().includes(needle) ||
        event.venue.toLowerCase().includes(needle) ||
        event.organizer_name.toLowerCase().includes(needle)
      );
    });
  }, [events, query, status]);

  const counts = useMemo(
    () => ({
      all: totalCount || events.length,
      published: events.filter((event) => event.status === "published").length,
      draft: events.filter((event) => event.status === "draft").length,
    }),
    [events, totalCount],
  );

  const partial = hasMore && totalCount > events.length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Katalog</p>
          <h1>Tadbirlar</h1>
          <p className="muted">
            {user?.roles.some((role) => role.code === "admin")
              ? "Administrator barcha tadbirlarni ko'radi."
              : user?.roles.some((role) => role.code === "organizer")
                ? "E'lon qilingan tadbirlar va o'zingizning qoralamalaringiz."
                : "Faqat e'lon qilingan tadbirlar ko'rinadi."}
          </p>
        </div>
        <div className="head-actions">
          {hasRole("organizer", "admin") ? (
            <Link to="/organizer/events/new" className="btn btn-primary">
              + Yangi tadbir
            </Link>
          ) : null}
        </div>
      </header>

      {error ? <ErrorBanner error={error} onRetry={() => void load()} /> : null}

      <div className="toolbar">
        <div className="segmented">
          <button
            type="button"
            className={scope === "all" ? "active" : ""}
            onClick={() => setScope("all")}
          >
            Barcha tadbirlar
          </button>
          {hasRole("organizer", "admin") ? (
            <button
              type="button"
              className={scope === "mine" ? "active" : ""}
              onClick={() => setScope("mine")}
            >
              Mening tadbirlarim
            </button>
          ) : null}
        </div>
        <input
          className="search-input"
          placeholder="Tadbir, joy yoki tashkilotchi..."
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className="filter-row">
        {[
          ["all", `Barchasi (${counts.all})`],
          ["published", `E'lon qilingan (${counts.published}${partial ? "+" : ""})`],
          ["draft", `Qoralama (${counts.draft}${partial ? "+" : ""})`],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`chip ${status === value ? "active" : ""}`}
            onClick={() => setStatus(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {partial ? (
        <div className="alert alert-info">
          <div className="alert-body">
            <strong>Qisman yuklangan</strong>
            <p>
              Serverda {totalCount} ta tadbir bor, hozir {events.length} tasi ko'rsatilmoqda.
              Filtrlar yuklangan yozuvlar bo'yicha ishlaydi.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? "Yuklanmoqda..." : "Hammasini yuklash"}
          </button>
        </div>
      ) : null}

      {loading ? (
        <PageLoader />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="[]"
          title="Tadbir topilmadi"
          description={
            query || status !== "all"
              ? "Filtrlarni o'zgartirib qayta urinib ko'ring."
              : "Hozircha mavjud tadbir yo'q."
          }
          action={
            hasRole("organizer", "admin") ? (
              <Link to="/organizer/events/new" className="btn btn-primary btn-sm">
                Tadbir yaratish
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="event-grid">
          {filtered.map((event) => {
            const starts = new Date(event.starts_at);
            const daysLeft = Math.ceil(
              (starts.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
            );
            return (
              <Link to={`/events/${event.id}`} key={event.id} className="event-card">
                <div className="event-card-top">
                  <span className="event-date">
                    {starts.toLocaleDateString("uz-UZ", {
                      day: "2-digit",
                      month: "short",
                    })}
                  </span>
                  <StatusBadge status={event.status} />
                </div>
                <h2>{event.title}</h2>
                <p className="event-venue">?? {event.venue}</p>
                <p className="event-desc">
                  {event.description || "Tavsif kiritilmagan."}
                </p>
                <div className="event-meta-row">
                  <span>{formatDate(event.starts_at)}</span>
                  <span>
                    {event.participant_count}/{event.capacity} ishtirokchi
                  </span>
                </div>
                <div className="capacity-bar" aria-hidden="true">
                  <span
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((event.participant_count / event.capacity) * 100),
                      )}%`,
                    }}
                  />
                </div>
                <div className="event-card-foot">
                  <span className="muted small">{event.organizer_name}</span>
                  {event.my_registration_status ? (
                    <StatusBadge status={event.my_registration_status} />
                  ) : event.is_full ? (
                    <span className="badge badge-cancelled">To'lgan</span>
                  ) : event.status === "published" ? (
                    <span className="badge badge-open">Ro'yxat ochiq</span>
                  ) : event.can_manage ? (
                    <span className="badge badge-draft">Boshqarish</span>
                  ) : null}
                </div>
                {event.status === "published" && daysLeft >= 0 ? (
                  <span className="event-days">
                    {daysLeft === 0 ? "Bugun" : `${daysLeft} kun qoldi`}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
