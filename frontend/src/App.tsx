import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { GuestRoute } from "./components/GuestRoute";
import { Layout } from "./components/Layout";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { AdminAuditPage } from "./pages/AdminAuditPage";
import { AdminUsersPage } from "./pages/AdminUsersPage";
import { AuthCallbackPage } from "./pages/AuthCallbackPage";
import { CheckInPage } from "./pages/CheckInPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EventDetailPage } from "./pages/EventDetailPage";
import { EventFormPage } from "./pages/EventFormPage";
import { EventsPage } from "./pages/EventsPage";
import { LoginPage } from "./pages/LoginPage";
import { MyTicketsPage } from "./pages/MyTicketsPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { OrganizerEventsPage } from "./pages/OrganizerEventsPage";
import { ParticipantsPage } from "./pages/ParticipantsPage";
import { RegisterPage } from "./pages/RegisterPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { SecurityPage } from "./pages/SecurityPage";
import { TwoFactorPage } from "./pages/TwoFactorPage";
import { VerifyEmailPage } from "./pages/VerifyEmailPage";

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route
            path="/login"
            element={
              <GuestRoute>
                <LoginPage />
              </GuestRoute>
            }
          />
          <Route
            path="/register"
            element={
              <GuestRoute>
                <RegisterPage />
              </GuestRoute>
            }
          />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/two-factor" element={<TwoFactorPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="events" element={<EventsPage />} />
            <Route path="events/:id" element={<EventDetailPage />} />
            <Route
              path="tickets"
              element={
                <ProtectedRoute permission="registration.read.own">
                  <MyTicketsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="checkin"
              element={
                <ProtectedRoute roles={["volunteer"]} permission="checkin.perform">
                  <CheckInPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="organizer/events"
              element={
                <ProtectedRoute roles={["organizer", "admin"]}>
                  <OrganizerEventsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="organizer/events/new"
              element={
                <ProtectedRoute roles={["organizer", "admin"]}>
                  <EventFormPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="organizer/events/:id/edit"
              element={
                <ProtectedRoute roles={["organizer", "admin"]}>
                  <EventFormPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="organizer/events/:id/participants"
              element={
                <ProtectedRoute roles={["organizer", "admin"]}>
                  <ParticipantsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="admin/users"
              element={
                <ProtectedRoute roles={["admin"]}>
                  <AdminUsersPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="admin/audit"
              element={
                <ProtectedRoute roles={["admin"]}>
                  <AdminAuditPage />
                </ProtectedRoute>
              }
            />
            <Route path="security" element={<SecurityPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
