import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import {
  EmptyState,
  ErrorBanner,
  PageLoader,
  StatusBadge,
  formatDate,
} from "../components/ui";
import { TicketQr } from "../components/TicketQr";
import type { Paginated, Registration } from "../types";

const PAGE_SIZE = 100;

export function MyTicketsPage() {
  const [tickets, setTickets] = useState<Registration[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState("active");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (active?: { current: boolean }) => {
    const isActive = () => !active || active.current;
    setLoading(true);
    setError(null);
    try {
      const data = await api<Paginated<Registration>>(
        `/api/registrations/my/?page=1&page_size=${PAGE_SIZE}`,
      );
      if (!isActive()) return;
      setTickets(data.results);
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
      let nextPage = Math.max(2, Math.floor(tickets.length / PAGE_SIZE) + 1);
      const collected = [...tickets];
      let next: string | null = "next";
      while (next) {
        const data: Paginated<Registration> = await api<Paginated<Registration>>(
          `/api/registrations/my/?page=${nextPage}&page_size=${PAGE_SIZE}`,
        );
        const existing = new Set(collected.map((t) => t.id));
        for (const item of data.results) {
          if (!existing.has(item.id)) collected.push(item);
        }
        setTickets([...collected]);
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
    if (filter === "all") return tickets;
    if (filter === "active")
      return tickets.filter((ticket) => ticket.status !== "cancelled");
    return tickets.filter((ticket) => ticket.status === filter);
  }, [tickets, filter]);

  async function cancel(ticket: Registration) {
    if (!window.confirm("Chiptani bekor qilishni tasdiqlaysizmi?")) return;
    setBusyId(ticket.id);
    setError(null);
    try {
      await api(`/api/registrations/${ticket.id}/cancel/`, { method: "POST" });
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <PageLoader />;

  const partial = hasMore && totalCount > tickets.length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Shaxsiy</p>
          <h1>Mening chiptalarim</h1>
          <p className="muted">
            QR token faqat sizga tegishli ro'yxatdan o'tish uchun imzolangan.
            Check-in faqat ko'ngilli tomonidan amalga oshiriladi.
          </p>
        </div>
        <Link to="/events" className="btn btn-primary">
          Tadbirlarni ko'rish
        </Link>
      </header>

      {error ? <ErrorBanner error={error} onRetry={() => void load()} /> : null}

      <div className="filter-row">
        {[
          ["active", "Faol"],
          ["registered", "Kutilmoqda"],
          ["checked_in", "Check-in qilingan"],
          ["cancelled", "Bekor qilingan"],
          ["all", "Barchasi"],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`chip ${filter === value ? "active" : ""}`}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
        <span className="muted small" style={{ marginLeft: "auto" }}>
          Jami: <strong>{totalCount}</strong>
          {partial ? ` (yuklangan: ${tickets.length})` : ""}
        </span>
      </div>

      {partial ? (
        <div className="alert alert-info">
          <div className="alert-body">
            <strong>Qisman yuklangan</strong>
            <p>Serverda {totalCount} ta chipta bor, hozir {tickets.length} tasi ko'rsatilmoqda.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? "Yuklanmoqda..." : "Hammasini yuklash"}
          </button>
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          icon="??"
          title="Chipta topilmadi"
          description="Tadbirlar bo'limidan tadbir tanlab, ro'yxatdan o'ting."
          action={
            <Link to="/events" className="btn btn-primary">
              Tadbirlarni ko'rish
            </Link>
          }
        />
      ) : (
        <div className="ticket-grid">
          {filtered.map((ticket) => {
            const expanded = open === ticket.id;
            const past = new Date(ticket.event_starts_at).getTime() < Date.now();
            return (
              <article
                key={ticket.id}
                className={`ticket-card ${ticket.status === "cancelled" ? "ticket-cancelled" : ""}`}
              >
                <div className="ticket-stub">
                  <span className="ticket-hole top" />
                  <div className="ticket-stub-head">
                    <span className="eyebrow">EventPass</span>
                    <StatusBadge status={ticket.status} statusDisplay={ticket.status_display} />
                  </div>
                  <h2>{ticket.event_title}</h2>
                  <p className="muted">?? {ticket.event_venue}</p>
                  <p className="ticket-date">{formatDate(ticket.event_starts_at)}</p>
                  <span className="ticket-code mono">
                    #{ticket.id.slice(0, 8).toUpperCase()}
                  </span>
                  <span className="ticket-hole bottom" />
                </div>

                <div className="ticket-side">
                  {expanded && ticket.status !== "cancelled" ? (
                    <TicketQr token={ticket.ticket_token} size={190} />
                  ) : (
                    <div className="ticket-qr-placeholder">
                      <span>QR</span>
                      <small>
                        {ticket.status === "cancelled"
                          ? "Bekor qilingan"
                          : ticket.status === "checked_in"
                            ? "Check-in qilingan"
                            : "QR ko'rsatish"}
                      </small>
                    </div>
                  )}
                  <div className="ticket-actions">
                    {ticket.status !== "cancelled" ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setOpen(expanded ? null : ticket.id)}
                      >
                        {expanded ? "Yopish" : "QR ko'rsatish"}
                      </button>
                    ) : null}
                    {ticket.status === "registered" && !past ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => cancel(ticket)}
                        disabled={busyId === ticket.id}
                      >
                        {busyId === ticket.id ? "..." : "Bekor qilish"}
                      </button>
                    ) : null}
                    <Link to={`/events/${ticket.event_id}`} className="btn btn-ghost btn-sm">
                      Tadbir
                    </Link>
                  </div>
                  <small className="muted block">
                    {ticket.checked_in_at
                      ? `Check-in: ${formatDate(ticket.checked_in_at)}`
                      : `Ro'yxatdan o'tgan: ${formatDate(ticket.registered_at)}`}
                  </small>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
