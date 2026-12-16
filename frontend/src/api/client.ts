import type { ApiErrorBody } from "../types";

export const API_BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");

let csrfToken: string | null = null;
let csrfInFlight: Promise<string> | null = null;
let csrfFetchId = 0;

type UnauthorizedHandler = (requestPath: string) => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export class ApiError extends Error {
  status: number;
  body: ApiErrorBody | null;

  constructor(status: number, body: ApiErrorBody | null) {
    super(describeError(status, body));
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }

  get code(): string | undefined {
    const value = this.body?.code;
    return typeof value === "string" ? value : undefined;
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
  // A manually supplied token invalidates any fetch still in flight.
  csrfFetchId += 1;
  csrfInFlight = null;
}

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

async function fetchCsrfToken(): Promise<string> {
  const response = await fetch(`${API_BASE}/api/auth/csrf/`, {
    credentials: "include",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new ApiError(response.status, { detail: "CSRF token olinmadi." });
  }
  const data = (await response.json().catch(() => null)) as {
    csrfToken?: string;
  } | null;
  const token = data?.csrfToken ?? readCookie("eventpass_csrftoken");
  if (!token) {
    throw new ApiError(500, { detail: "CSRF cookie topilmadi." });
  }
  return token;
}

export async function ensureCsrf(force = false): Promise<string> {
  if (csrfToken && !force) return csrfToken;
  if (csrfInFlight) return csrfInFlight;

  const fetchId = ++csrfFetchId;
  const task = (async () => {
    const token = await fetchCsrfToken();
    if (csrfFetchId === fetchId) csrfToken = token;
    return token;
  })();
  csrfInFlight = task;
  try {
    return await task;
  } finally {
    if (csrfInFlight === task) csrfInFlight = null;
  }
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS", "TRACE"]);

// These endpoints are authentication entry points: a 401 means bad credentials
// or an expired pending 2FA step, not an expired application session.
// /api/auth/me/ is included because bootstrap and the OAuth callback handle
// "not authenticated" locally.
const UNAUTHORIZED_EXEMPT_PATHS = new Set([
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/csrf",
  "/api/auth/2fa/verify",
  "/api/auth/password-reset/request",
  "/api/auth/password-reset/confirm",
  "/api/auth/google/start",
  "/api/auth/google/callback",
  "/api/auth/me",
]);

function normalizedPath(path: string): string {
  const pathname = path.split("?")[0].split("#")[0];
  return pathname.replace(/\/$/, "");
}

function isUnauthorizedExempt(path: string): boolean {
  return UNAUTHORIZED_EXEMPT_PATHS.has(normalizedPath(path));
}

function isCsrfFailure(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  const body = data as ApiErrorBody;
  const detail = typeof body.detail === "string" ? body.detail : "";
  const code = typeof body.code === "string" ? body.code : "";
  // Django/DRF returns 403 with "CSRF Failed: ..." in detail and the generic
  // "permission_denied" code, so ordinary permission denials must not match.
  return /csrf/i.test(detail) || code === "csrf_failed" || code === "csrf";
}

type RequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  rawBody?: BodyInit;
};

type Attempt = {
  response: Response;
  data: unknown;
};

async function performRequest(
  path: string,
  options: RequestOptions,
  method: string,
  headers: Headers,
  body: BodyInit | undefined,
): Promise<Attempt> {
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
    return { response, data: undefined };
  }

  const contentType = response.headers.get("content-type") ?? "";
  const data = contentType.includes("application/json")
    ? await response.json().catch(() => null)
    : null;
  return { response, data };
}

function notifyUnauthorized(path: string, status: number): void {
  if (status !== 401 || isUnauthorizedExempt(path) || !unauthorizedHandler) return;
  unauthorizedHandler(path);
}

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

  const safe = SAFE_METHODS.has(method);
  if (!safe) {
    headers.set("X-CSRFToken", await ensureCsrf());
  }

  let attempt = await performRequest(path, options, method, headers, body);

  if (!safe && attempt.response.status === 403 && isCsrfFailure(attempt.data)) {
    setCsrfToken(null);
    const freshToken = await ensureCsrf(true);
    headers.set("X-CSRFToken", freshToken);
    attempt = await performRequest(path, options, method, headers, body);
  }

  notifyUnauthorized(path, attempt.response.status);

  if (!attempt.response.ok) {
    throw new ApiError(attempt.response.status, attempt.data as ApiErrorBody | null);
  }
  return attempt.data as T;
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
  return error instanceof ApiError && error.status === 401;
}
