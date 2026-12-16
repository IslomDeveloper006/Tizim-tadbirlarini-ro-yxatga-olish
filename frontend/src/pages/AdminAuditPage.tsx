import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import {
  ErrorBanner,
  Notice,
  PageLoader,
  Pagination,
  StatusBadge,
  formatDate,
} from "../components/ui";
import type { AuditLogEntry, Paginated } from "../types";

const PAGE_SIZE = 20;

export function AdminAuditPage() {
  const [rows, setRows] = useState<AuditLogEntry[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [actionInput, setActionInput] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [outcome, setOutcome] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [verify, setVerify] = useState<{ valid: boolean; message: string } | null>(
    null,
  );
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);

  const load = useCallback(async (active?: { current: boolean }) => {
    const isActive = () => !active || active.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(PAGE_SIZE),
      });
      if (actionFilter.trim()) params.set("action", actionFilter.trim());
      if (outcome) params.set("outcome", outcome);
      const data = await api<Paginated<AuditLogEntry>>(
        `/api/audit/logs/?${params.toString()}`,
      );
      if (!isActive()) return;
      setRows(data.results);
      setCount(data.count);
    } catch (err) {
      if (isActive()) setError(err);
    } finally {
      if (isActive()) setLoading(false);
    }
  }, [actionFilter, outcome, page]);

  useEffect(() => {
    const active = { current: true };
    void load(active);
    return () => {
      active.current = false;
    };
  }, [load]);

  async function verifyChain() {
    setVerifyBusy(true);
    setError(null);
    try {
      setVerify(
        await api<{ valid: boolean; message: string }>("/api/audit/verify/"),
      );
    } catch (err) {
      setError(err);
    } finally {
      setVerifyBusy(false);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Administrator</p>
          <h1>Audit jurnali</h1>
          <p className="muted">
            Append-only jurnal. Har bir yozuv oldingi yozuv hash’ini o‘z ichiga oladi;
            o‘zgartirish zanjirni buzadi.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={verifyChain}
          disabled={verifyBusy}
        >
          {verifyBusy ? "Tekshirilmoqda…" : "Hash-zanjirni tekshirish"}
        </button>
      </header>

      {error ? <ErrorBanner error={error} onRetry={() => void load()} /> : null}
      {verify ? (
        <Notice tone={verify.valid ? "success" : "warning"} title={verify.valid ? "Zanjir butun" : "Zanjir buzilgan"}>
          {verify.message}
        </Notice>
      ) : null}

      <div className="toolbar">
        <form
          className="search-form"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setActionFilter(actionInput.trim());
          }}
        >
          <input
            className="search-input"
            placeholder="Amal nomi (masalan auth.login)…"
            value={actionInput}
            onChange={(event) => setActionInput(event.target.value)}
          />
          <button type="submit" className="btn btn-ghost">
            Filtrlash
          </button>
        </form>
        <select
          className="select-compact"
          value={outcome}
          onChange={(event) => {
            setPage(1);
            setOutcome(event.target.value);
          }}
        >
          <option value="">Barcha natijalar</option>
          <option value="success">Muvaffaqiyatli</option>
          <option value="failure">Muvaffaqiyatsiz</option>
          <option value="denied">Rad etilgan</option>
        </select>
      </div>

      {loading ? (
        <PageLoader />
      ) : (
        <div className="panel table-panel">
          <table className="data-table audit-table">
            <thead>
              <tr>
                <th>Vaqt</th>
                <th>Amal</th>
                <th>Natija</th>
                <th>Aktor</th>
                <th>Nishon</th>
                <th>IP</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="nowrap">{formatDate(row.created_at)}</td>
                  <td>
                    <code className="action-code">{row.action}</code>
                  </td>
                  <td>
                    <StatusBadge status={row.outcome} />
                  </td>
                  <td>{row.actor_email ?? "—"}</td>
                  <td>
                    {row.target_type ? (
                      <span className="mono small">
                        {row.target_type}:{row.target_id.slice(0, 10)}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="mono small">{row.ip ?? "—"}</td>
                  <td className="align-right">
                    {Object.keys(row.metadata ?? {}).length > 0 ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setExpanded(expanded === row.id ? null : row.id)}
                      >
                        {expanded === row.id ? "Yopish" : "Metadata"}
                      </button>
                    ) : null}
                    {expanded === row.id ? (
                      <pre className="metadata-pre">
                        {JSON.stringify(row.metadata, null, 2)}
                      </pre>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPage={setPage} />
        </div>
      )}
    </div>
  );
}
