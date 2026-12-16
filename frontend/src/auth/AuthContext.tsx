import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import {
  ApiError,
  api,
  ensureCsrf,
  setCsrfToken,
  setUnauthorizedHandler,
} from "../api/client";
import type { User } from "../types";

export const OAUTH_FROM_STORAGE_KEY = "eventpass_oauth_from";

type LoginResult = {
  twofa_required: boolean;
  user?: User;
  message?: string;
};

export type LogoutResult = {
  ok: boolean;
  revoked?: number;
};

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  bootstrapError: ApiError | null;
  retryBootstrap: () => Promise<void>;
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyTwoFactor: (code: string, method: "totp" | "backup") => Promise<void>;
  register: (input: {
    email: string;
    full_name: string;
    password: string;
    password_confirm: string;
  }) => Promise<{ detail: string; verification_required?: boolean; email?: string }>;
  logout: () => Promise<LogoutResult>;
  logoutAll: () => Promise<LogoutResult>;
  refreshUser: () => Promise<User | null>;
  startGoogle: (from?: string) => Promise<void>;
  hasRole: (...codes: string[]) => boolean;
  can: (permission: string) => boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function isAuthFailure(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

function asApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof Error) {
    return new ApiError(0, { detail: error.message });
  }
  return new ApiError(0, { detail: "Sessiya tekshirib bo‘lmadi." });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<ApiError | null>(null);
  const unauthorizedRedirected = useRef(false);

  const clearSession = useCallback(() => {
    setUser(null);
    setCsrfToken(null);
  }, []);

  const clearSessionAndRefreshCsrf = useCallback(async () => {
    clearSession();
    await ensureCsrf(true).catch(() => null);
  }, [clearSession]);

  const applyUser = useCallback((nextUser: User) => {
    unauthorizedRedirected.current = false;
    setBootstrapError(null);
    setUser(nextUser);
  }, []);

  const bootstrap = useCallback(async () => {
    setLoading(true);
    setBootstrapError(null);
    try {
      const me = await api<User>("/api/auth/me/");
      applyUser(me);
    } catch (error) {
      if (isAuthFailure(error)) {
        clearSession();
      } else {
        // Network errors and 5xx are not "logged out": keep local session state
        // and expose a retryable bootstrap error instead.
        setBootstrapError(asApiError(error));
      }
    } finally {
      setLoading(false);
    }
  }, [applyUser, clearSession]);

  const retryBootstrap = useCallback(async () => {
    await bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (unauthorizedRedirected.current) return;
      unauthorizedRedirected.current = true;
      clearSession();

      if (window.location.pathname === "/login") return;
      const from = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      navigate("/login", { replace: true, state: { from } });
    });
    return () => setUnauthorizedHandler(null);
  }, [clearSession, navigate]);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const me = await api<User>("/api/auth/me/");
      applyUser(me);
      return me;
    } catch (error) {
      if (isAuthFailure(error)) {
        clearSession();
        return null;
      }
      // Transient errors must stay visible to callers such as the OAuth
      // callback, which distinguishes them from a missing session.
      throw error;
    }
  }, [applyUser, clearSession]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await api<{
      user?: User;
      csrfToken?: string;
      twofa_required?: boolean;
      message?: string;
    }>("/api/auth/login/", {
      method: "POST",
      body: { email, password },
    });
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    unauthorizedRedirected.current = false;
    setBootstrapError(null);
    if (data.twofa_required) {
      setUser(null);
      return { twofa_required: true, message: data.message };
    }
    if (data.user) setUser(data.user);
    return { twofa_required: false, user: data.user };
  }, []);

  const verifyTwoFactor = useCallback(
    async (code: string, method: "totp" | "backup") => {
      const data = await api<{ user: User; csrfToken?: string }>(
        "/api/auth/2fa/verify/",
        { method: "POST", body: { code, method } },
      );
      if (data.csrfToken) setCsrfToken(data.csrfToken);
      applyUser(data.user);
    },
    [applyUser],
  );

  const register = useCallback(
    async (input: {
      email: string;
      full_name: string;
      password: string;
      password_confirm: string;
    }) => {
      return await api<{ detail: string; verification_required?: boolean; email?: string }>(
        "/api/auth/register/",
        { method: "POST", body: input },
      );
    },
    [],
  );

  const logout = useCallback(async (): Promise<LogoutResult> => {
    try {
      await api("/api/auth/logout/", { method: "POST" });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
      // An already-expired session is still a successful local logout.
    }
    await clearSessionAndRefreshCsrf();
    return { ok: true };
  }, [clearSessionAndRefreshCsrf]);

  const logoutAll = useCallback(async (): Promise<LogoutResult> => {
    let revoked: number | undefined;
    try {
      const data = await api<{ revoked: number }>("/api/auth/logout-all/", {
        method: "POST",
      });
      revoked = data.revoked;
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
      // Any other failure keeps the user logged in for the caller to report.
    }
    await clearSessionAndRefreshCsrf();
    return { ok: true, revoked };
  }, [clearSessionAndRefreshCsrf]);

  const startGoogle = useCallback(async (from?: string) => {
    if (from) {
      sessionStorage.setItem(OAUTH_FROM_STORAGE_KEY, from);
    } else {
      sessionStorage.removeItem(OAUTH_FROM_STORAGE_KEY);
    }
    const data = await api<{ authorization_url: string }>(
      "/api/auth/google/start/",
      { method: "POST" },
    );
    window.location.assign(data.authorization_url);
  }, []);

  const hasRole = useCallback(
    (...codes: string[]) => {
      if (!user) return false;
      return user.roles.some((role) => codes.includes(role.code));
    },
    [user],
  );

  const can = useCallback(
    (permission: string) => Boolean(user?.permissions?.includes(permission)),
    [user],
  );

  const value = useMemo(
    () => ({
      user,
      loading,
      bootstrapError,
      retryBootstrap,
      login,
      verifyTwoFactor,
      register,
      logout,
      logoutAll,
      refreshUser,
      startGoogle,
      hasRole,
      can,
    }),
    [
      user,
      loading,
      bootstrapError,
      retryBootstrap,
      login,
      verifyTwoFactor,
      register,
      logout,
      logoutAll,
      refreshUser,
      startGoogle,
      hasRole,
      can,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth AuthProvider ichida ishlatilishi kerak");
  return context;
}

export function roleLabel(code: string): string {
  const labels: Record<string, string> = {
    participant: "Ishtirokchi",
    organizer: "Tashkilotchi",
    volunteer: "Ko‘ngilli",
    admin: "Administrator",
  };
  return labels[code] ?? code;
}
