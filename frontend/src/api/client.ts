import type { ApiErrorBody } from "../types";

export const API_BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");

let csrfToken: string | null = null;

export class ApiError extends Error {
  status: number;
  body: ApiErrorBody | null;

  constructor(status: number, body: ApiErrorBody | null) {
    super(describeError(status, body));
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

function readCookie(name: string): string | null {
  const prefix = `${name}=`;
  for (const chunk of document.cookie.split(";")) {
    const value = chunk.trim();
    if (value.startsWith(prefix)) {
      return decodeURIComponent(value.slice(prefix.length));
    }
  }
  return null;
}

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

export async function ensureCsrf(force = false): Promise<string> {
  if (csrfToken && !force) return csrfToken;
  const response = await fetch(`${API_BASE}/api/auth/csrf/`, {
    credentials: "include",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new ApiError(response.status, { detail: "CSRF token olinmadi." });
  }
  const data = (await response.json()) as { csrfToken?: string };
  csrfToken = data.csrfToken ?? readCookie("eventpass_csrftoken");
  if (!csrfToken) {
    throw new ApiError(500, { detail: "CSRF cookie topilmadi." });
  }
  return csrfToken;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS", "TRACE"]);

type RequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  rawBody?: BodyInit;
};

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");

  let body: BodyInit | undefined;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
  } else if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.body);
  }

  if (!SAFE_METHODS.has(method)) {
    headers.set("X-CSRFToken", await ensureCsrf());
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      method,
      headers,
      body,
      credentials: "include",
    });
  } catch {
    throw new ApiError(0, {
      detail: "Server bilan aloqa yo'q. Internet yoki backend ishlayotganini tekshiring.",
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  const data = contentType.includes("application/json")
    ? await response.json().catch(() => null)
    : null;

  if (!response.ok) {
    throw new ApiError(response.status, data as ApiErrorBody | null);
  }
  return data as T;
}

function describeError(status: number, body: ApiErrorBody | null): string {
  if (!body) {
    if (status === 403) return "Ruxsat yo'q yoki CSRF tekshiruvi muvaffaqiyatsiz.";
    if (status === 401) return "Avval tizimga kiring.";
    return `Xatolik (HTTP ${status}).`;
  }
  if (typeof body.detail === "string" && body.detail.trim()) {
    return body.detail;
  }
  const parts: string[] = [];
  for (const [key, value] of Object.entries(body)) {
    if (key === "code") continue;
    if (Array.isArray(value)) {
      parts.push(`${key}: ${value.join(" ")}`);
    } else if (typeof value === "string") {
      parts.push(`${key}: ${value}`);
    }
  }
  return parts.length ? parts.join("\n") : `Xatolik (HTTP ${status}).`;
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}
