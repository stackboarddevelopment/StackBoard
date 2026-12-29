interface UserPayload {
  avatar_url?: string | null;
  created_at?: string;
  email: string;
  google_connected?: boolean;
  google_email?: string | null;
  has_password?: boolean;
  id: number;
  status?: string;
  two_factor_enabled?: boolean;
  username: string;
}

interface SessionAccount {
  avatar_url?: string | null;
  email: string;
  google_connected?: boolean;
  google_email?: string | null;
  has_password?: boolean;
  iat?: number;
  id: number;
  last_accessed: number;
  sid?: string;
  status?: string;
  two_factor_enabled?: boolean;
  username: string;
}

interface MultiAccountSessionPayload {
  accounts: SessionAccount[];
  activeId: number;
  exp?: number;
  iat?: number;
  sid?: string;
}

export type {
  MultiAccountSessionPayload,
  SessionAccount,
  UserPayload
};
