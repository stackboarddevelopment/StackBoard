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
  exp?: number;
  google_connected?: boolean;
  google_email?: string | null;
  has_password?: boolean;
  iat?: number;
  id: number;
  last_accessed: number;
  permissions?: string[];
  roles?: string[];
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
  AdminAccessSummary,
  AdminPageItem,
  AdminScopeContext,
  MultiAccountSessionPayload,
  SessionAccount,
  UserPayload
};
