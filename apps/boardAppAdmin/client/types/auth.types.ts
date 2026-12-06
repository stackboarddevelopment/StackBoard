interface AdminPageItem {
  icon: string;
  id: number;
  is_enabled: boolean;
  label_key: string;
  module_key: string;
  required_permission: string;
  route_path: string;
  sort_order: number;
}

interface AdminScopeContext {
  appId: number | null;
  code: string;
  description: string | null;
  icon: string;
  isGlobal: boolean;
  name: string;
  pages: AdminPageItem[];
  permissions: string[];
  roles: string[];
  slug: string;
}

interface AdminAccessSummary {
  accessibleScopes: AdminScopeContext[];
  globalPermissions: string[];
  globalRoles: string[];
  hasAdminAccess: boolean;
  hasGlobalAccess: boolean;
}

interface UserPayload {
  avatar_url?: string | null;
  created_at?: string;
  email: string;
  google_connected?: boolean;
  google_email?: string | null;
  has_password?: boolean;
  id: number;
  permissions?: string[];
  roles?: string[];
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
  id: number;
  last_accessed: number;
  permissions?: string[];
  roles?: string[];
  status?: string;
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
  adminContext?: AdminAccessSummary | null;
  error?: string;
  message?: string;
  ok?: boolean;
  preferences?: UserPreferences | null;
  user: UserPayload | null;
}

export type {
  AdminAccessSummary,
  AdminPageItem,
  AdminScopeContext,
  AuthStateResponse,
  SessionAccount,
  UserPayload,
  UserPreferences
};
