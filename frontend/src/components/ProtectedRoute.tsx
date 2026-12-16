import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { ErrorBanner, PageLoader } from "./ui";

export function ProtectedRoute({
  children,
  roles,
  permission,
}: {
  children: ReactNode;
  roles?: string[];
  permission?: string;
}) {
  const { user, loading, bootstrapError, retryBootstrap, hasRole, can } = useAuth();
  const location = useLocation();

  if (loading) return <PageLoader />;

  if (bootstrapError) {
    return (
      <div className="auth-page auth-page-center">
        <section className="auth-panel auth-panel-full">
          <div className="auth-card auth-card-narrow">
            <div className="callback-status">
              <div className="callback-icon error">!</div>
              <h2>Sessiya tekshirib bo'lmadi</h2>
              <p className="muted">
                Server bilan aloqa yoki vaqtinchalik xatolik yuz berdi. Qayta
                urinib ko'ring.
              </p>
              <ErrorBanner
                error={bootstrapError}
                onRetry={() => void retryBootstrap()}
              />
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (roles && roles.length > 0 && !hasRole(...roles)) {
    return <Forbidden message="Bu sahifa uchun sizda tegishli rol yo'q." />;
  }
  if (permission && !can(permission)) {
    return <Forbidden message="Bu amal uchun ruxsat berilmagan." />;
  }
  return <>{children}</>;
}

export function Forbidden({ message }: { message: string }) {
  return (
    <div className="forbidden">
      <div className="forbidden-code">403</div>
      <h1>Ruxsat yo'q</h1>
      <p>{message}</p>
      <p className="muted">
        Bu himoya serverda ham tekshiriladi: interfeysni chetlab o'tish mumkin
        emas.
      </p>
    </div>
  );
}
