interface UserPayload {
  ai_tokens_balance?: number;
  avatar_url?: string | null;
  coins_balance?: number;
  created_at?: string;
  email: string;
  google_connected?: boolean;
  google_email?: string | null;
  has_password?: boolean;
  id: number;
  permissions?: string[];
  roles?: string[];
  storage_limit_bytes?: number;
  storage_used_bytes?: number;
  subscription_status?: string;
  subscription_tier?: string;
  two_factor_enabled?: boolean;
  username: string;
}

interface SessionAccount {
  ai_tokens_balance?: number;
  avatar_url?: string | null;
  coins_balance?: number;
  email: string;
  google_connected?: boolean;
  google_email?: string | null;
  has_password?: boolean;
  id: number;
  last_accessed: number;
  permissions?: string[];
  roles?: string[];
  storage_limit_bytes?: number;
  storage_used_bytes?: number;
  subscription_tier?: string;
  two_factor_enabled?: boolean;
  username: string;
}

interface UserPreferences {
  extended_alerts: boolean;
  high_contrast: boolean;
  language: string;
  reduce_motion: boolean;
  theme: 'dark' | 'light' | 'system';
}

interface AuthStateResponse {
  accounts: SessionAccount[];
  error?: string;
  message?: string;
  ok?: boolean;
  preferences?: UserPreferences | null;
  user: UserPayload | null;
}

export type {
  AuthStateResponse,
  SessionAccount,
  UserPayload,
  UserPreferences
};
