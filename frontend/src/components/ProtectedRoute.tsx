import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { PageLoader } from "./ui";

export function ProtectedRoute({
  children,
  roles,
  permission,
}: {
  children: ReactNode;
  roles?: string[];
  permission?: string;
}) {
  const { user, loading, hasRole, can } = useAuth();
  const location = useLocation();

  if (loading) return <PageLoader />;
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (roles && roles.length > 0 && !hasRole(...roles)) {
    return <Forbidden message="Bu sahifa uchun sizda tegishli rol yo‘q." />;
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
      <h1>Ruxsat yo‘q</h1>
      <p>{message}</p>
      <p className="muted">
        Bu himoya serverda ham tekshiriladi: interfeysni chetlab o‘tish mumkin
        emas.
      </p>
    </div>
  );
}
