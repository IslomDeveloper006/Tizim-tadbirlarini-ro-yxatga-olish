import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { roleLabel, useAuth } from "../auth/AuthContext";
import {
  ErrorBanner,
  PageLoader,
  Pagination,
  formatDate,
  initials,
} from "../components/ui";
import type { AdminUser, Paginated, Role } from "../types";

const PAGE_SIZE = 20;

export function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const [rows, setRows] = useState<AdminUser[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<unknown>(null);

  const load = useCallback(async (active?: { current: boolean }) => {
    const isActive = () => !active || active.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(PAGE_SIZE),
      });
      if (search) params.set("search", search);
      if (roleFilter) params.set("role", roleFilter);
      const data = await api<Paginated<AdminUser>>(
        `/api/auth/admin/users/?${params.toString()}`,
      );
      if (!isActive()) return;
      setRows(data.results);
      setCount(data.count);
    } catch (err) {
      if (isActive()) setError(err);
    } finally {
      if (isActive()) setLoading(false);
    }
  }, [page, roleFilter, search]);

  useEffect(() => {
    const active = { current: true };
    void load(active);
    return () => {
      active.current = false;
    };
  }, [load]);

  useEffect(() => {
    void (async () => {
      try {
        setRoles(await api<Role[]>("/api/auth/admin/roles/"));
      } catch {
        // The users table already surfaces authorization errors.
      }
    })();
  }, []);

  // Rol sonlari faqat joriy sahifadagi yuklangan yozuvlar bo'yicha bo'lar edi;
  // jami son serverdan kelmaydi, shuning uchun bu yerda ko'rsatilmaydi.

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  function openRoleModal(target: AdminUser) {
    setEditing(target);
    setSelectedRoles(target.role_codes);
    setModalError(null);
  }

  async function saveRoles() {
    if (!editing) return;
    setModalBusy(true);
    setModalError(null);
    try {
      const updated = await api<AdminUser>(
        `/api/auth/admin/users/${editing.id}/roles/`,
        { method: "PUT", body: { roles: selectedRoles } },
      );
      setRows((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      setEditing(null);
    } catch (err) {
      setModalError(err);
    } finally {
      setModalBusy(false);
    }
  }

  async function toggleBlock(target: AdminUser) {
    let reason = "";
    if (!target.is_blocked) {
      const entered = window.prompt("Bloklash sababini kiriting:", target.blocked_reason || "");
      if (entered === null) return;
      reason = entered;
    }
    try {
      const updated = await api<AdminUser>(
        `/api/auth/admin/users/${target.id}/block/`,
        { method: "POST", body: { blocked: !target.is_blocked, reason } },
      );
      setRows((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Administrator</p>
          <h1>Foydalanuvchilar</h1>
          <p className="muted">
            Rollarni o‘zgartirish, akkauntni bloklash va sessiyalarni bekor qilish.
            Oxirgi admin rolini olib tashlash bloklangan.
          </p>
        </div>
      </header>

      {error ? <ErrorBanner error={error} onRetry={() => void load()} /> : null}

      <div className="toolbar">
        <form className="search-form" onSubmit={submitSearch}>
          <input
            className="search-input"
            placeholder="Email yoki ism bo‘yicha qidirish…"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
          <button type="submit" className="btn btn-ghost">
            Qidirish
          </button>
        </form>
        <select
          value={roleFilter}
          onChange={(event) => {
            setPage(1);
            setRoleFilter(event.target.value);
          }}
          className="select-compact"
        >
          <option value="">Barcha rollar</option>
          {roles.map((role) => (
            <option key={role.code} value={role.code}>
              {role.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <PageLoader />
      ) : (
        <div className="panel table-panel">
          <table className="data-table users-table">
            <thead>
              <tr>
                <th>Foydalanuvchi</th>
                <th>Rollar</th>
                <th>Holat</th>
                <th>Sessiyalar</th>
                <th>Ro‘yxatdan o‘tgan</th>
                <th className="align-right">Amallar</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div className="user-cell">
                      <span className="avatar avatar-sm">{initials(row.full_name)}</span>
                      <div>
                        <strong>{row.full_name}</strong>
                        <small className="muted block">{row.email}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="badge-row">
                      {row.role_codes.map((code) => (
                        <span key={code} className="badge badge-role">
                          {roleLabel(code)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    {row.is_blocked ? (
                      <span className="badge badge-denied" title={row.blocked_reason}>
                        Bloklangan
                      </span>
                    ) : row.is_active ? (
                      <span className="badge badge-success">Faol</span>
                    ) : (
                      <span className="badge badge-draft">Nofaol</span>
                    )}
                  </td>
                  <td>{row.active_sessions}</td>
                  <td>{formatDate(row.date_joined)}</td>
                  <td>
                    <div className="table-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => openRoleModal(row)}
                        disabled={row.id === currentUser?.id}
                      >
                        Rollar
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${row.is_blocked ? "btn-ghost" : "btn-danger"}`}
                        onClick={() => toggleBlock(row)}
                        disabled={row.id === currentUser?.id}
                      >
                        {row.is_blocked ? "Blokdan chiqarish" : "Bloklash"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPage={setPage} />
        </div>
      )}

      {editing ? (
        <div className="modal-scrim" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal-head">
              <div>
                <p className="eyebrow">Rol boshqaruvi</p>
                <h2>{editing.full_name}</h2>
                <p className="muted">{editing.email}</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setEditing(null)}
                aria-label="Yopish"
              >
                ✕
              </button>
            </div>
            {modalError ? <ErrorBanner error={modalError} /> : null}
            <div className="role-options">
              {roles.map((role) => (
                <label key={role.code} className="role-option">
                  <input
                    type="checkbox"
                    checked={selectedRoles.includes(role.code)}
                    onChange={(event) => {
                      setSelectedRoles((prev) =>
                        event.target.checked
                          ? [...prev, role.code]
                          : prev.filter((code) => code !== role.code),
                      );
                    }}
                  />
                  <span>
                    <strong>{role.name}</strong>
                    <small>{role.description}</small>
                  </span>
                </label>
              ))}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setEditing(null)}
              >
                Bekor qilish
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={saveRoles}
                disabled={modalBusy || selectedRoles.length === 0}
              >
                {modalBusy ? "Saqlanmoqda…" : "Rollarni saqlash"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
