import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { roleLabel, useAuth } from "../auth/AuthContext";
import {
  EmptyState,
  ErrorBanner,
  PageLoader,
  StatusBadge,
  formatDate,
} from "../components/ui";
import type {
  AdminStats,
  EventItem,
  Paginated,
  Registration,
} from "../types";

export function DashboardPage() {
  const { user, hasRole, can } = useAuth();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [eventsTotal, setEventsTotal] = useState(0);
  const [tickets, setTickets] = useState<Registration[]>([]);
  const [ticketsTotal, setTicketsTotal] = useState(0);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const canReadOwnTickets = can("registration.read.own");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const eventsData = await api<Paginated<EventItem>>("/api/events/?page_size=100");
        if (cancelled) return;
        setEvents(eventsData.results);
        setEventsTotal(eventsData.count);

        if (canReadOwnTickets) {
          const ticketsData = await api<Paginated<Registration>>("/api/registrations/my/?page_size=100");
          if (cancelled) return;
          setTickets(ticketsData.results);
          setTicketsTotal(ticketsData.count);
        } else {
          setTickets([]);
          setTicketsTotal(0);
        }

        if (hasRole("admin")) {
          const statsData = await api<AdminStats>("/api/auth/admin/stats/");
          if (cancelled) return;
          setStats(statsData);
        } else {
          setStats(null);
        }
      } catch (err) {
        if (!cancelled) setError(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [canReadOwnTickets, hasRole]);

  const upcoming = useMemo(
    () =>
      [...events]
        .filter((event) => new Date(event.starts_at).getTime() > Date.now())
        .sort(
          (a, b) =>
            new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime(),
        )
        .slice(0, 4),
    [events],
  );

  const activeTickets = tickets.filter((ticket) => ticket.status !== "cancelled");
  const activeTicketsTotal =
    ticketsTotal > tickets.length
      ? ticketsTotal - (tickets.length - activeTickets.length)
      : activeTickets.length;
  const checkedInShown = activeTickets.filter((ticket) => ticket.status === "checked_in").length;
  const showEventsApprox = eventsTotal > events.length;
  const showTicketsApprox = ticketsTotal > tickets.length;
  const canCheckIn = hasRole("volunteer") && can("checkin.perform");

  if (loading) return <PageLoader />;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Boshqaruv paneli</p>
          <h1>
            Salom, <span className="accent">{user?.full_name.split(" ")[0]}</span>
          </h1>
          <p className="muted">
            {user?.roles.map((role) => roleLabel(role.code)).join(" · ")} sifatida
            tizimdasiz.
          </p>
        </div>
        <div className="head-actions">
          <Link to="/events" className="btn btn-primary">
            Tadbirlarni ko&apos;rish
          </Link>
          {hasRole("organizer", "admin") ? (
            <Link to="/organizer/events/new" className="btn btn-ghost">
              + Tadbir yaratish
            </Link>
          ) : null}
        </div>
      </header>

      {error ? <ErrorBanner error={error} /> : null}

      <section className="stat-grid">
        <article className="stat-card">
          <span className="stat-label">Mavjud tadbirlar</span>
          <strong>{eventsTotal}</strong>
          <small>
            {upcoming.length} ta yaqinlashayotgan
            {showEventsApprox ? " (ro'yxatda birinchi 100 tasi ko'rsatilgan)" : ""}
          </small>
        </article>

        {canReadOwnTickets ? (
          <article className="stat-card">
            <span className="stat-label">Faol chiptalar</span>
            <strong>{activeTicketsTotal}</strong>
            <small>
              {showTicketsApprox
                ? `Ko'rsatilganidan ${checkedInShown} ta check-in qilingan`
                : `${checkedInShown} ta check-in qilingan`}
            </small>
          </article>
        ) : (
          <article className="stat-card highlight">
            <span className="stat-label">Tashkilotchi rejimi</span>
            <strong className="stat-text">Faqat o'z tadbirlaringiz</strong>
            <small>Ishtirokchilar ro'yxati faqat sizga tegishli tadbirlarda</small>
          </article>
        )}

        {stats ? (
          <>
            <article className="stat-card">
              <span className="stat-label">Foydalanuvchilar</span>
              <strong>{stats.users}</strong>
              <small>{stats.blocked_users} ta bloklangan</small>
            </article>
            <article className="stat-card">
              <span className="stat-label">Faol sessiyalar</span>
              <strong>{stats.active_sessions}</strong>
              <small>{stats.registrations} ta ro'yxatdan o'tish</small>
            </article>
          </>
        ) : (
          <>
            <article className="stat-card highlight">
              <span className="stat-label">Ruxsat modeli</span>
              <strong className="stat-text">RBAC + ABAC</strong>
              <small>Har bir so'rov server tomonda tekshiriladi</small>
            </article>
            <article className="stat-card highlight">
              <span className="stat-label">Sessiya xavfsizligi</span>
              <strong className="stat-text">CSRF + Timeout</strong>
              <small>Idle 30 daq. · absolute 12 soat</small>
            </article>
          </>
        )}
      </section>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Yaqinlashayotgan tadbirlar</h2>
              <p className="muted">
                Ro'yxatdan o'tish uchun ochiq tadbirlar
                {showEventsApprox ? " (birinchi 100 ta ichidan)." : "."}
              </p>
            </div>
            <Link to="/events" className="text-link">
              Barchasi &rarr;
            </Link>
          </div>

          {upcoming.length === 0 ? (
            <EmptyState
              icon="[]"
              title="Hozircha tadbir yo'q"
              description="Tadbirlar e'lon qilinganda shu yerda ko'rinadi."
              action={
                hasRole("organizer", "admin") ? (
                  <Link to="/organizer/events/new" className="btn btn-primary btn-sm">
                    Birinchi tadbirni yaratish
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <ul className="event-list">
              {upcoming.map((event) => (
                <li key={event.id}>
                  <Link to={`/events/${event.id}`} className="event-row">
                    <div className="date-tile">
                      <strong>
                        {new Date(event.starts_at).toLocaleDateString("uz-UZ", {
                          day: "2-digit",
                        })}
                      </strong>
                      <small>
                        {new Date(event.starts_at).toLocaleDateString("uz-UZ", {
                          month: "short",
                        })}
                      </small>
                    </div>
                    <div className="event-row-body">
                      <strong>{event.title}</strong>
                      <small>
                        {event.venue} · {formatDate(event.starts_at)}
                      </small>
                    </div>
                    <StatusBadge status={event.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Tezkor amallar</h2>
              <p className="muted">Rolingizga mos bo'limlar.</p>
            </div>
          </div>
          <div className="quick-grid">
            {canReadOwnTickets ? (
              <Link to="/tickets" className="quick-card">
                <span className="quick-icon">[]</span>
                <strong>Chiptalarim</strong>
                <small>QR chiptani ko'rish va bekor qilish</small>
              </Link>
            ) : null}
            {canCheckIn ? (
              <Link to="/checkin" className="quick-card">
                <span className="quick-icon">&lt;/&gt;</span>
                <strong>Check-in</strong>
                <small>QR skanerlash yoki kod kiritish</small>
              </Link>
            ) : null}
            {hasRole("organizer", "admin") ? (
              <Link to="/organizer/events" className="quick-card">
                <span className="quick-icon">+</span>
                <strong>Mening tadbirlarim</strong>
                <small>Ishtirokchilar va sig'im nazorati</small>
              </Link>
            ) : null}
            {hasRole("admin") ? (
              <>
                <Link to="/admin/users" className="quick-card">
                  <span className="quick-icon">@</span>
                  <strong>Foydalanuvchilar</strong>
                  <small>Rollar, bloklash va sessiyalar</small>
                </Link>
                <Link to="/admin/audit" className="quick-card">
                  <span className="quick-icon">#</span>
                  <strong>Audit jurnali</strong>
                  <small>Hash-zanjirni tekshirish</small>
                </Link>
              </>
            ) : null}
            <Link to="/security" className="quick-card">
              <span className="quick-icon">*</span>
              <strong>Xavfsizlik</strong>
              <small>2FA, sessiyalar va profil</small>
            </Link>
          </div>
        </section>
      </div>

      {hasRole("organizer") && !hasRole("admin") ? (
        <section className="panel abac-panel">
          <div className="abac-mark">ABAC</div>
          <div>
            <h3>Ishtirokchilar ko'rinishi cheklangan</h3>
            <p>
              Tashkilotchi sifatida faqat <strong>o'zingiz yaratgan tadbirlar</strong>{" "}
              ishtirokchilarini ko'rishingiz mumkin. Boshqa tashkilotchi tadbiriga
              API orqali murojaat qilish ham 403 bilan rad etiladi.
            </p>
          </div>
        </section>
      ) : null}
    </div>
  );
}
