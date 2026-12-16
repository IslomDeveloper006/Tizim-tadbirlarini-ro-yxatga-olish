import type { ReactNode } from "react";
import { ApiError } from "../api/client";

export function Spinner({ label = "Yuklanmoqda…" }: { label?: string }) {
  return (
    <div className="spinner-wrap" role="status" aria-live="polite">
      <span className="spinner" />
      <span>{label}</span>
    </div>
  );
}

export function PageLoader() {
  return (
    <div className="page-loader">
      <Spinner />
    </div>
  );
}

export function ErrorBanner({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  if (!error) return null;
  const message =
    error instanceof ApiError || error instanceof Error
      ? error.message
      : String(error);
  return (
    <div className="alert alert-error" role="alert">
      <span className="alert-icon" aria-hidden="true">
        !
      </span>
      <div className="alert-body">
        <strong>Xatolik</strong>
        <p>{message}</p>
      </div>
      {onRetry ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
          Qayta urinish
        </button>
      ) : null}
    </div>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "success" | "warning";
  title?: string;
  children: ReactNode;
}) {
  return (
    <div className={`alert alert-${tone}`}>
      <div className="alert-body">
        {title ? <strong>{title}</strong> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon = "○",
  title,
  description,
  action,
}: {
  icon?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon" aria-hidden="true">
        {icon}
      </div>
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Qoralama",
  published: "E'lon qilingan",
  cancelled: "Bekor qilingan",
  completed: "Tugagan",
  registered: "Ro'yxatdan o'tgan",
  checked_in: "Check-in qilingan",
  success: "Muvaffaqiyatli",
  failure: "Muvaffaqiyatsiz",
  denied: "Rad etilgan",
  active: "Faol",
  inactive: "Nofaol",
  blocked: "Bloklangan",
};

export function StatusBadge({
  status,
  statusDisplay,
}: {
  status: string;
  statusDisplay?: string | null;
}) {
  const label = statusDisplay?.trim() || (STATUS_LABELS[status] ?? status);
  return <span className={`badge badge-${status}`}>{label}</span>;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("uz-UZ", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatDateOnly(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("uz-UZ", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export function Pagination({
  count,
  page,
  pageSize,
  onPage,
}: {
  count: number;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  if (totalPages <= 1) {
    return (
      <p className="pagination-single">
        Jami: <strong>{count}</strong>
      </p>
    );
  }
  return (
    <div className="pagination">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        ← Oldingi
      </button>
      <span>
        {page} / {totalPages} · jami <strong>{count}</strong>
      </span>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={page >= totalPages}
        onClick={() => onPage(page + 1)}
      >
        Keyingi →
      </button>
    </div>
  );
}
