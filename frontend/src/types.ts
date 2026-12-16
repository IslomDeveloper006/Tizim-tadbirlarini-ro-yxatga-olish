export type Role = {
  code: string;
  name: string;
  description?: string;
};

export type User = {
  id: number;
  email: string;
  full_name: string;
  roles: Role[];
  permissions: string[];
  primary_role?: string | null;
  is_blocked: boolean;
  two_factor_enabled: boolean;
  google_linked: boolean;
  date_joined: string;
};

export type AdminUser = {
  id: number;
  email: string;
  full_name: string;
  roles: Role[];
  role_codes: string[];
  is_active: boolean;
  is_blocked: boolean;
  blocked_reason: string;
  google_linked: boolean;
  date_joined: string;
  last_login: string | null;
  active_sessions: number;
};

export type EventStatus = "draft" | "published" | "cancelled" | "completed";

export type EventItem = {
  id: string;
  title: string;
  description: string;
  venue: string;
  starts_at: string;
  ends_at: string;
  status: EventStatus;
  capacity: number;
  organizer_id: number;
  organizer_name: string;
  participant_count: number;
  is_full: boolean;
  can_manage: boolean;
  my_registration_status: string | null;
  my_registration_id: string | null;
  created_at: string;
};

export type Registration = {
  id: string;
  event_id: string;
  event_title: string;
  event_starts_at: string;
  event_venue: string;
  status: "registered" | "cancelled" | "checked_in";
  status_display: string;
  ticket_token: string;
  registered_at: string;
  checked_in_at: string | null;
  cancelled_at: string | null;
};

export type OrganizerRegistration = {
  id: string;
  participant_name: string;
  participant_email: string;
  status: "registered" | "cancelled" | "checked_in";
  status_display: string;
  registered_at: string;
  checked_in_at: string | null;
  checked_in_by_name: string | null;
};

export type SessionRecord = {
  id: number;
  ip: string | null;
  user_agent: string;
  created_at: string;
  last_seen_at: string;
  idle_expires_at: string;
  absolute_expires_at: string;
  current: boolean;
};

export type AuditLogEntry = {
  id: number;
  created_at: string;
  actor: number | null;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string;
  outcome: "success" | "failure" | "denied";
  ip: string | null;
  user_agent: string;
  metadata: Record<string, unknown>;
  prev_hash: string;
  entry_hash: string;
};

export type Paginated<T> = {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
};

export type CheckInResult = {
  status: string;
  participant_name: string;
  event_title: string;
  checked_in_at: string | null;
};

export type AdminStats = {
  users: number;
  blocked_users: number;
  events: number;
  registrations: number;
  active_sessions: number;
};

export type ApiErrorBody = {
  detail?: string;
  code?: string;
  [key: string]: unknown;
};
