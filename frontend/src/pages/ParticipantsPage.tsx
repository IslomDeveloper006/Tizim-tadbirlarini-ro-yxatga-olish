import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import {
  EmptyState,
  ErrorBanner,
  PageLoader,
  StatusBadge,
  formatDate,
} from "../components/ui";
import type { EventItem, OrganizerRegistration, Paginated } from "../types";

export function ParticipantsPage() {
  const { id } = useParams<{ id: string }>();
  const [event, setEvent] = useState<EventItem | null>(null);
  const [rows, setRows] = useState<OrganizerRegistration[]>([]);
  const [count, setCount] = useState(0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [eventData, registrations] = await Promise.all([
        api<EventItem>(`/api/events/${id}/`),
        api<Paginated<OrganizerRegistration>>(
          `/api/events/${id}/registrations/?page_size=100`,
        ),
      ]);
      setEvent(eventData);
      setRows(registrations.results);
      setCount(registrations.count);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (status !== "all" && row.status !== status) return false;
      if (!needle) return true;
      return (
        row.participant_name.toLowerCase().includes(needle) ||
        row.participant_email.toLowerCase().includes(needle)
      );
    });
  }, [rows, query, status]);

  const summary = useMemo(
    () => ({
      total: rows.length,
      registered: rows.filter((row) => row.status === "registered").length,
      checked: rows.filter((row) => row.status === "checked_in").length,
      cancelled: rows.filter((row) => row.status === "cancelled").length,
    }),
    [rows],
  );

  function exportCsv() {
    const header = [
      "Ism",
      "Email",
      "Holat",
      "Ro'yxatdan o'tgan",
      "Check-in vaqti",
      "Check-in qilgan",
    ];
    const lines = [header.join(",")];
    for (const row of filtered) {
      lines.push(
        [
          row.participant_name,
          row.participant_email,
          row.status_display,
          row.registered_at,
          row.checked_in_at ?? "",
          row.checked_in_by_name ?? "",
        ]
          .map((value) => `"${String(value).replace(/"/g, '""')}"`)
          .join(","),
      );
    }
    const blob = new Blob([`\uFEFF${lines.join("\n")}`], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ishtirokchilar-${id?.slice(0, 8) ?? "tadbir"}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (loading) return <PageLoader />;

  return (
    <div className="page">
      <div className="breadcrumbs">
        <Link to="/organizer/events">Mening tadbirlarim</Link>
        <span>/</span>
        <span>{event?.title ?? "Ishtirokchilar"}</span>
      </div>

      <header className="page-head">
        <div>
          <p className="eyebrow">ABAC himoyalangan</p>
          <h1>Ishtirokchilar</h1>
          <p className="muted">
            {event ? (
              <>
                <strong>{event.title}</strong> · {event.venue} ·{" "}
                {formatDate(event.starts_at)}
              </>
            ) : (
              "Tadbir ma’lumotlari"
            )}
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn btn-ghost" onClick={exportCsv}>
            CSV eksport
          </button>
          {event ? (
            <Link to={`/events/${event.id}`} className="btn btn-ghost">
              Tadbir sahifasi
            </Link>
          ) : null}
        </div>
      </header>

      {error ? <ErrorBanner error={error} onRetry={load} /> : null}

      <section className="stat-grid stat-grid-four">
        <article className="stat-card compact">
          <span className="stat-label">Jami</span>
          <strong>{summary.total}</strong>
        </article>
        <article className="stat-card compact">
          <span className="stat-label">Kutilmoqda</span>
          <strong>{summary.registered}</strong>
        </article>
        <article className="stat-card compact">
          <span className="stat-label">Check-in</span>
          <strong>{summary.checked}</strong>
        </article>
        <article className="stat-card compact">
          <span className="stat-label">Bekor qilingan</span>
          <strong>{summary.cancelled}</strong>
        </article>
      </section>

      <div className="toolbar">
        <div className="segmented">
          {[
            ["all", "Barchasi"],
            ["registered", "Kutilmoqda"],
            ["checked_in", "Check-in"],
            ["cancelled", "Bekor"],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={status === value ? "active" : ""}
              onClick={() => setStatus(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          className="search-input"
          placeholder="Ism yoki email bo‘yicha qidirish…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className="alert alert-info">
        <div className="alert-body">
          <strong>ABAC qoidasi</strong>
          <p>
            Bu ro‘yxat faqat tadbir egasi (yoki administrator) uchun. Boshqa
            tashkilotchi tadbir ID sini bilsa ham API 403 qaytaradi va urinish
            audit jurnaliga yoziladi.
          </p>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="◉"
          title={rows.length === 0 ? "Hali ishtirokchi yo‘q" : "Natija topilmadi"}
          description={
            rows.length === 0
              ? "Ishtirokchilar ro‘yxatdan o‘tganda shu yerda paydo bo‘ladi."
              : "Qidiruv yoki filtrni o‘zgartiring."
          }
        />
      ) : (
        <div className="panel table-panel">
          <table className="data-table">
            <thead>
              <tr>
                <th>Ishtirokchi</th>
                <th>Holat</th>
                <th>Ro‘yxatdan o‘tgan</th>
                <th>Check-in</th>
                <th>Kim qildi</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.participant_name}</strong>
                    <small className="muted block">{row.participant_email}</small>
                  </td>
                  <td>
                    <StatusBadge status={row.status} />
                  </td>
                  <td>{formatDate(row.registered_at)}</td>
                  <td>{formatDate(row.checked_in_at)}</td>
                  <td>{row.checked_in_by_name ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pagination-single">
            Ko‘rsatilmoqda: <strong>{filtered.length}</strong> / serverdagi jami{" "}
            <strong>{count}</strong>
          </p>
        </div>
      )}
    </div>
  );
}
