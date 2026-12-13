import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { API_BASE, ApiError, api, ensureCsrf, setCsrfToken } from "../api/client";
import type { User } from "../types";

type LoginResult = {
  twofa_required: boolean;
  user?: User;
  message?: string;
};

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  verifyTwoFactor: (code: string, method: "totp" | "backup") => Promise<void>;
  register: (input: {
    email: string;
    full_name: string;
    password: string;
    password_confirm: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<number>;
  refreshUser: () => Promise<User | null>;
  startGoogle: () => Promise<void>;
  hasRole: (...codes: string[]) => boolean;
  can: (permission: string) => boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const me = await api<User>("/api/auth/me/");
      setUser(me);
      return me;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        setUser(null);
      }
      return null;
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await refreshUser();
      setLoading(false);
    })();
  }, [refreshUser]);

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
      setUser(data.user);
    },
    [],
  );

  const register = useCallback(
    async (input: {
      email: string;
      full_name: string;
      password: string;
      password_confirm: string;
    }) => {
      await api("/api/auth/register/", { method: "POST", body: input });
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await api("/api/auth/logout/", { method: "POST" });
    } finally {
      setUser(null);
      setCsrfToken(null);
      await ensureCsrf(true).catch(() => null);
    }
  }, []);

  const logoutAll = useCallback(async () => {
    try {
      const data = await api<{ revoked: number }>("/api/auth/logout-all/", {
        method: "POST",
      });
      return data.revoked;
    } finally {
      setUser(null);
      setCsrfToken(null);
      await ensureCsrf(true).catch(() => null);
    }
  }, []);

  const startGoogle = useCallback(async () => {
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
