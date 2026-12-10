import type { UserPayload } from '../types/auth.types.js';

function sanitizeUser(user: any): UserPayload {
  return {
    avatar_url: user.avatar_url ?? null,
    created_at: user.created_at ? new Date(user.created_at).toISOString() : undefined,
    email: user.email,
    google_connected: Boolean(user.google_id || user.google_connected),
    google_email: user.google_email || null,
    has_password: Boolean(user.password_hash || user.has_password),
    id: user.id,
    permissions: Array.isArray(user.permissions) ? user.permissions : [],
    roles: Array.isArray(user.roles) ? user.roles : [],
    status: user.status || 'active',
    two_factor_enabled: Boolean(user.two_factor_enabled),
    username: user.username,
  };
}

export {
  sanitizeUser
};
