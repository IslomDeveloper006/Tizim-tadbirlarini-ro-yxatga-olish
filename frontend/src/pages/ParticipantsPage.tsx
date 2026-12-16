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

const PAGE_SIZE = 100;

function safeCell(value: unknown): string {
  const s = String(value ?? "");
  // Prevent spreadsheet formula injection when CSV is opened in Excel/Sheets.
  if (/^[\t\r\n]*[=+\-@]/.test(s)) return `'${s}`;
  return s;
}

function csvEscape(value: unknown): string {
  return `"${safeCell(value).replace(/"/g, '""')}"`;
}

export function ParticipantsPage() {
  const { id } = useParams<{ id: string }>();
  const [event, setEvent] = useState<EventItem | null>(null);
  const [rows, setRows] = useState<OrganizerRegistration[]>([]);
  const [count, setCount] = useState(0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async (active?: { current: boolean }) => {
    if (!id) return;
    const isActive = () => !active || active.current;
    setLoading(true);
    setError(null);
    try {
      const [eventData, registrations] = await Promise.all([
        api<EventItem>(`/api/events/${id}/`),
        api<Paginated<OrganizerRegistration>>(
          `/api/events/${id}/registrations/?page=1&page_size=${PAGE_SIZE}`,
        ),
      ]);
      if (!isActive()) return;
      setEvent(eventData);
      setRows(registrations.results);
      setCount(registrations.count);
    } catch (err) {
      if (isActive()) setError(err);
    } finally {
      if (isActive()) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const active = { current: true };
    void load(active);
    return () => {
      active.current = false;
    };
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
      total: count,
      loaded: rows.length,
      registered: rows.filter((row) => row.status === "registered").length,
      checked: rows.filter((row) => row.status === "checked_in").length,
      cancelled: rows.filter((row) => row.status === "cancelled").length,
    }),
    [rows, count],
  );

  async function fetchAllRegistrations(): Promise<OrganizerRegistration[]> {
    if (!id) return [];
    const collected: OrganizerRegistration[] = [];
    let page = 1;
    let next: string | null = "next";
    while (next) {
      const data: Paginated<OrganizerRegistration> = await api<Paginated<OrganizerRegistration>>(
        `/api/events/${id}/registrations/?page=${page}&page_size=${PAGE_SIZE}`,
      );
      collected.push(...data.results);
      next = data.next;
      page += 1;
      if (!data.next || data.results.length === 0) break;
      // Safety cap in case of unexpected pagination loops.
      if (page > 10000) break;
    }
    // Deduplicate defensively.
    const seen = new Set<string>();
    return collected.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  }

  async function exportCsv() {
    if (!id) return;
    setExporting(true);
    setError(null);
    try {
      const allRows = await fetchAllRegistrations();
      const needle = query.trim().toLowerCase();
      const exportRows = allRows.filter((row) => {
        if (status !== "all" && row.status !== status) return false;
        if (!needle) return true;
        return (
          row.participant_name.toLowerCase().includes(needle) ||
          row.participant_email.toLowerCase().includes(needle)
        );
      });

      const header = [
        "Ism",
        "Email",
        "Holat",
        "Ro'yxatdan o'tgan",
        "Check-in vaqti",
        "Check-in qilgan",
      ];
      const lines = [header.join(",")];
      for (const row of exportRows) {
        lines.push(
          [
            row.participant_name,
            row.participant_email,
            row.status_display || row.status,
            row.registered_at,
            row.checked_in_at ?? "",
            row.checked_in_by_name ?? "",
          ]
            .map(csvEscape)
            .join(","),
        );
      }
      const blob = new Blob([`\uFEFF${lines.join("\n")}`], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `ishtirokchilar-${id.slice(0, 8)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err);
    } finally {
      setExporting(false);
    }
  }

  if (loading) return <PageLoader />;

  const partial = count > rows.length;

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
                <strong>{event.title}</strong> ? {event.venue} ?{" "}
                {formatDate(event.starts_at)}
              </>
            ) : (
              "Tadbir ma'lumotlari"
            )}
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn btn-ghost" onClick={() => void exportCsv()} disabled={exporting}>
            {exporting ? "Eksport qilinmoqda..." : "CSV eksport (barchasi)"}
          </button>
          {event ? (
            <Link to={`/events/${event.id}`} className="btn btn-ghost">
              Tadbir sahifasi
            </Link>
          ) : null}
        </div>
      </header>

      {error ? <ErrorBanner error={error} onRetry={() => void load()} /> : null}

      <section className="stat-grid stat-grid-four">
        <article className="stat-card compact">
          <span className="stat-label">Jami (server)</span>
          <strong>{summary.total}</strong>
        </article>
        <article className="stat-card compact">
          <span className="stat-label">Kutilmoqda (yuklangan)</span>
          <strong>{summary.registered}</strong>
        </article>
        <article className="stat-card compact">
          <span className="stat-label">Check-in (yuklangan)</span>
          <strong>{summary.checked}</strong>
        </article>
        <article className="stat-card compact">
          <span className="stat-label">Bekor qilingan (yuklangan)</span>
          <strong>{summary.cancelled}</strong>
        </article>
      </section>

      {partial ? (
        <div className="alert alert-info">
          <div className="alert-body">
            <strong>Qisman yuklangan</strong>
            <p>
              Serverda {count} ta ishtirokchi bor, hozir {rows.length} tasi yuklangan.
              Jadval va yuqoridagi holat bo'yicha hisoblar faqat yuklangan yozuvlar asosida.
              CSV eksport barcha sahifalarni yuklab oladi.
            </p>
          </div>
        </div>
      ) : null}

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
          placeholder="Ism yoki email bo'yicha qidirish..."
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className="alert alert-info">
        <div className="alert-body">
          <strong>ABAC qoidasi</strong>
          <p>
            Bu ro'yxat faqat tadbir egasi (yoki administrator) uchun. Boshqa
            tashkilotchi tadbir ID sini bilsa ham API 403 qaytaradi va urinish
            audit jurnaliga yoziladi.
          </p>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="??"
          title={rows.length === 0 ? "Hali ishtirokchi yo'q" : "Natija topilmadi"}
          description={
            rows.length === 0
              ? "Ishtirokchilar ro'yxatdan o'tganda shu yerda paydo bo'ladi."
              : "Qidiruv yoki filtrni o'zgartiring."
          }
        />
      ) : (
        <div className="panel table-panel">
          <table className="data-table">
            <thead>
              <tr>
                <th>Ishtirokchi</th>
                <th>Holat</th>
                <th>Ro'yxatdan o'tgan</th>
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
                    <StatusBadge status={row.status} statusDisplay={row.status_display} />
                  </td>
                  <td>{formatDate(row.registered_at)}</td>
                  <td>{formatDate(row.checked_in_at)}</td>
                  <td>{row.checked_in_by_name ?? "?"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pagination-single">
            Ko'rsatilmoqda: <strong>{filtered.length}</strong> / yuklangan <strong>{rows.length}</strong> / serverdagi jami{" "}
            <strong>{count}</strong>
          </p>
        </div>
      )}
    </div>
  );
}
