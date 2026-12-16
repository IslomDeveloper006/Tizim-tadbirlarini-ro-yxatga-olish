import { useState, type ReactNode } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { roleLabel, useAuth } from "../auth/AuthContext";
import { ErrorBanner, initials } from "./ui";

type IconName =
  | "home"
  | "calendar"
  | "ticket"
  | "scan"
  | "megaphone"
  | "users"
  | "shield"
  | "audit"
  | "logout"
  | "menu"
  | "close";

function Icon({ name, size = 19 }: { name: IconName; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  const paths: Record<IconName, ReactNode> = {
    home: (
      <>
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V21h14V9.5" />
        <path d="M9 21v-6h6v6" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M16 3v4M8 3v4M3 11h18" />
      </>
    ),
    ticket: (
      <>
        <path d="M3 9a2 2 0 0 0 0 4v4a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-4a2 2 0 0 1 0-4V6a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1z" />
        <path d="M13 5v2M13 11v2M13 17v2" strokeDasharray="1 2" />
      </>
    ),
    scan: (
      <>
        <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
        <path d="M4 12h16" />
      </>
    ),
    megaphone: (
      <>
        <path d="m3 11 18-6v14L3 13z" />
        <path d="M7 12.5V18a2 2 0 0 0 4 0v-4" />
        <path d="M21 10v4" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3.2" />
        <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
        <path d="M16 5.5a3 3 0 0 1 0 5.8M18 14.5a5.5 5.5 0 0 1 3.5 5.5" />
      </>
    ),
    shield: (
      <>
        <path d="M12 3 4.5 6v6c0 4.5 3.2 7.7 7.5 9 4.3-1.3 7.5-4.5 7.5-9V6z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    audit: (
      <>
        <path d="M5 3h10l4 4v14H5z" />
        <path d="M9 8h6M9 12h6M9 16h4" />
      </>
    ),
    logout: (
      <>
        <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
        <path d="M10 17l5-5-5-5M15 12H3" />
      </>
    ),
    menu: <path d="M4 6h16M4 12h16M4 18h16" />,
    close: <path d="m5 5 14 14M19 5 5 19" />,
  };
  return <svg {...common}>{paths[name]}</svg>;
}

type NavItem = {
  to: string;
  label: string;
  icon: IconName;
  roles?: string[];
  end?: boolean;
};

export function Layout() {
  const { user, hasRole, can, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Check-in backendda ham faqat ko‘ngilli roli va checkin.perform ruxsati
  // bilan bajariladi, shuning uchun adminlarga bu havola ko‘rsatilmaydi.
  const checkInItems: NavItem[] =
    hasRole("volunteer") && can("checkin.perform")
      ? [{ to: "/checkin", label: "QR check-in", icon: "scan" }]
      : [];

  const items: NavItem[] = [
    { to: "/", label: "Bosh sahifa", icon: "home", end: true },
    { to: "/events", label: "Tadbirlar", icon: "calendar" },
    ...(can("registration.read.own")
      ? [{ to: "/tickets", label: "Mening chiptalarim", icon: "ticket" as const }]
      : []),
    ...checkInItems,
    {
      to: "/organizer/events",
      label: "Mening tadbirlarim",
      icon: "megaphone",
      roles: ["organizer", "admin"],
    },
    {
      to: "/admin/users",
      label: "Foydalanuvchilar",
      icon: "users",
      roles: ["admin"],
    },
    {
      to: "/admin/audit",
      label: "Audit jurnali",
      icon: "audit",
      roles: ["admin"],
    },
    { to: "/security", label: "Xavfsizlik", icon: "shield" },
  ];

  const visible = items.filter(
    (item) => !item.roles || (item.roles && hasRole(...item.roles)),
  );

  async function handleLogout() {
    setError(null);
    try {
      const result = await logout();
      if (!result.ok) {
        setError("Chiqish bajarilmadi.");
        return;
      }
      navigate("/login", { replace: true });
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div className="shell">
      <button
        type="button"
        className="mobile-menu btn btn-ghost"
        aria-label="Menyu"
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={open ? "close" : "menu"} size={22} />
      </button>

      {open ? (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="Menyuni yopish"
          onClick={() => setOpen(false)}
        />
      ) : null}

      <aside className={`sidebar ${open ? "sidebar-open" : ""}`}>
        <NavLink to="/" className="brand" onClick={() => setOpen(false)}>
          <span className="brand-mark">E</span>
          <span>
            <strong>EventPass</strong>
            <small>Tadbirlar platformasi</small>
          </span>
        </NavLink>

        <nav className="nav">
          {visible.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setOpen(false)}
              className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-foot">
          {user ? (
            <div className="user-card">
              <div className="avatar">{initials(user.full_name)}</div>
              <div className="user-meta">
                <strong>{user.full_name}</strong>
                <small>{user.roles.map((role) => roleLabel(role.code)).join(" · ")}</small>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={handleLogout}
                title="Chiqish"
                aria-label="Chiqish"
              >
                <Icon name="logout" />
              </button>
            </div>
          ) : null}
          <p className="sidebar-note">Session + CSRF · Argon2id · RBAC/ABAC</p>
        </div>
      </aside>

      <main className="main">
        {error ? <ErrorBanner error={error} /> : null}
        <Outlet />
      </main>
    </div>
  );
}
