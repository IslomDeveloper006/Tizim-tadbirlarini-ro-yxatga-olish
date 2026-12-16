import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api/client";
import { ErrorBanner, PageLoader } from "../components/ui";
import type { EventItem } from "../types";

type FormState = {
  title: string;
  description: string;
  venue: string;
  starts_at: string;
  ends_at: string;
  status: string;
  capacity: string;
};

function defaultForm(): FormState {
  const start = new Date();
  start.setDate(start.getDate() + 7);
  start.setHours(10, 0, 0, 0);
  const end = new Date(start);
  end.setHours(13, 0, 0, 0);
  return {
    title: "",
    description: "",
    venue: "",
    starts_at: toLocalInput(start),
    ends_at: toLocalInput(end),
    status: "published",
    capacity: "100",
  };
}

function toLocalInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function fromIso(value: string): string {
  return toLocalInput(new Date(value));
}

export function EventFormPage() {
  const { id } = useParams<{ id: string }>();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const [form, setForm] = useState<FormState>(defaultForm);
  const [loading, setLoading] = useState(editing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [loadError, setLoadError] = useState<unknown>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void (async () => {
      try {
        const event = await api<EventItem>(`/api/events/${id}/`);
        if (cancelled) return;
        setForm({
          title: event.title,
          description: event.description,
          venue: event.venue,
          starts_at: fromIso(event.starts_at),
          ends_at: fromIso(event.ends_at),
          status: event.status,
          capacity: String(event.capacity),
        });
      } catch (err) {
        if (!cancelled) setLoadError(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  function update(key: keyof FormState, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      title: form.title.trim(),
      description: form.description.trim(),
      venue: form.venue.trim(),
      starts_at: new Date(form.starts_at).toISOString(),
      ends_at: new Date(form.ends_at).toISOString(),
      status: form.status,
      capacity: Number(form.capacity),
    };
    try {
      const saved = editing
        ? await api<EventItem>(`/api/events/${id}/`, { method: "PATCH", body })
        : await api<EventItem>("/api/events/", { method: "POST", body });
      navigate(`/events/${saved.id}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <PageLoader />;

  return (
    <div className="page page-narrow">
      <div className="breadcrumbs">
        <Link to="/organizer/events">Mening tadbirlarim</Link>
        <span>/</span>
        <span>{editing ? "Tahrirlash" : "Yangi tadbir"}</span>
      </div>

      <header className="page-head">
        <div>
          <p className="eyebrow">Tashkilotchi</p>
          <h1>{editing ? "Tadbirni tahrirlash" : "Yangi tadbir yaratish"}</h1>
          <p className="muted">
            Tadbir egasi server tomonda joriy foydalanuvchi sifatida belgilanadi —
            uni so‘rov orqali almashtirib bo‘lmaydi.
          </p>
        </div>
      </header>

      {loadError ? <ErrorBanner error={loadError} /> : null}
      {error ? <ErrorBanner error={error} /> : null}

      <form onSubmit={handleSubmit} className="panel form-stack">
        <div className="form-grid">
          <label className="field field-span">
            <span>Tadbir nomi</span>
            <input
              value={form.title}
              onChange={(event) => update("title", event.target.value)}
              maxLength={180}
              placeholder="Masalan: Yoshlar innovatsiya forumi"
              required
            />
          </label>
          <label className="field field-span">
            <span>Tavsif</span>
            <textarea
              value={form.description}
              onChange={(event) => update("description", event.target.value)}
              rows={4}
              placeholder="Tadbir haqida qisqacha ma’lumot"
            />
          </label>
          <label className="field field-span">
            <span>Manzil</span>
            <input
              value={form.venue}
              onChange={(event) => update("venue", event.target.value)}
              maxLength={200}
              placeholder="Toshkent, IT Park"
              required
            />
          </label>
          <label className="field">
            <span>Boshlanish</span>
            <input
              type="datetime-local"
              value={form.starts_at}
              onChange={(event) => update("starts_at", event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Tugash</span>
            <input
              type="datetime-local"
              value={form.ends_at}
              onChange={(event) => update("ends_at", event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Sig‘im</span>
            <input
              type="number"
              min={1}
              max={100000}
              value={form.capacity}
              onChange={(event) => update("capacity", event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Holat</span>
            <select
              value={form.status}
              onChange={(event) => update("status", event.target.value)}
            >
              <option value="draft">Qoralama — faqat sizga ko‘rinadi</option>
              <option value="published">E’lon qilingan — ro‘yxat ochiq</option>
              {editing ? <option value="cancelled">Bekor qilingan</option> : null}
              {editing ? <option value="completed">Tugagan</option> : null}
            </select>
          </label>
        </div>

        <div className="form-actions">
          <Link to={editing ? `/events/${id}` : "/organizer/events"} className="btn btn-ghost">
            Bekor qilish
          </Link>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Saqlanmoqda…" : editing ? "O‘zgarishlarni saqlash" : "Tadbir yaratish"}
          </button>
        </div>
      </form>
    </div>
  );
}
