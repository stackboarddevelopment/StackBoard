import { appPool, centralPool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { getAppByCode, getConfiguredAppCode } from './role.service.js';
import { getRedisClient } from '../config/redis.config.js';
import { decryptTotpSecret, encryptTotpSecret, hashBackupCode } from './two-factor.service.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { verifyPassword } from './auth.service.js';

interface UserAppProfileRow extends RowDataPacket {
  ai_tokens_balance: number;
  cancel_at_period_end: number;
  coins_balance: number;
  created_at: string;
  storage_limit_bytes: number;
  storage_used_bytes: number;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_period_end: string | null;
  subscription_status: string;
  subscription_tier: string;
  updated_at: string;
  user_id: number;
}

interface UserRow extends RowDataPacket {
  ai_tokens_balance?: number;
  avatar_url: string | null;
  cancel_at_period_end?: number;
  coins_balance?: number;
  created_at: string;
  email: string;
  google_email: string | null;
  google_id: string | null;
  id: number;
  last_login_at: string | null;
  last_login_ip: string | null;
  password_hash: string | null;
  registration_ip: string | null;
  status: 'active' | 'disabled' | 'suspended';
  storage_limit_bytes?: number;
  storage_used_bytes?: number;
  stripe_customer_id?: string | null;
  stripe_subscription_id?: string | null;
  subscription_period_end?: string | null;
  subscription_status?: string;
  subscription_tier?: string;
  two_factor_enabled: number;
  updated_at: string;
  username: string;
  uuid: string;
}

interface UserPreferences {
  extended_alerts: boolean;
  high_contrast: boolean;
  language: string;
  reduce_motion: boolean;
  theme: string;
}

const ALLOWED_THEMES = new Set(['dark', 'light', 'system']);
const LANGUAGE_CODE_REGEX = /^[a-z]{2}(-[a-z]{2})?$/;

const DEFAULT_PREFERENCES: UserPreferences = {
  extended_alerts: false,
  high_contrast: false,
  language: 'es',
  reduce_motion: false,
  theme: 'system',
};

const DEFAULT_APP_PROFILE = {
  ai_tokens_balance: 100,
  cancel_at_period_end: 0,
  coins_balance: 0,
  storage_limit_bytes: 5368709120,
  storage_used_bytes: 0,
  stripe_customer_id: null as string | null,
  stripe_subscription_id: null as string | null,
  subscription_period_end: null as string | null,
  subscription_status: 'inactive',
  subscription_tier: 'free',
};

async function invalidateUserCache(userId: number): Promise<void> {
  try {
    const redis = getRedisClient();
    const appCode = getConfiguredAppCode();
    await redis.del(
      `user:cache:${userId}`,
      `user:cache:${appCode}:${userId}`,
      `user:cache:board_app_template:${userId}`,
      `user:cache:board_app_admin:${userId}`,
      `user:cache:spriteboard:${userId}`,
      `user:auth_status:${userId}`,
      `admin:access:${userId}`
    );
  } catch {}
}

async function ensureUserAppProfile(userId: number): Promise<void> {
  await appPool.execute(
    'INSERT IGNORE INTO user_app_profiles (user_id) VALUES (?)',
    [userId]
  );
}

async function getUserAppProfile(userId: number): Promise<typeof DEFAULT_APP_PROFILE> {
  const [rows] = await appPool.execute<UserAppProfileRow[]>(
    'SELECT * FROM user_app_profiles WHERE user_id = ? LIMIT 1',
    [userId]
  );
  if (rows[0]) {
    return {
      ai_tokens_balance: Number(rows[0].ai_tokens_balance ?? 100),
      cancel_at_period_end: Number(rows[0].cancel_at_period_end ?? 0),
      coins_balance: Number(rows[0].coins_balance ?? 0),
      storage_limit_bytes: Number(rows[0].storage_limit_bytes ?? 5368709120),
      storage_used_bytes: Number(rows[0].storage_used_bytes ?? 0),
      stripe_customer_id: rows[0].stripe_customer_id || null,
      stripe_subscription_id: rows[0].stripe_subscription_id || null,
      subscription_period_end: rows[0].subscription_period_end || null,
      subscription_status: rows[0].subscription_status || 'inactive',
      subscription_tier: rows[0].subscription_tier || 'free',
    };
  }

  await ensureUserAppProfile(userId);
  return { ...DEFAULT_APP_PROFILE };
}

function hydrateUserSecret(row: UserRow | undefined): UserRow | null {
  if (!row) return null;
  if (row.two_factor_secret) {
    return {
      ...row,
      two_factor_secret: decryptTotpSecret(row.two_factor_secret) || null,
    };
  }
  return row;
}

async function findUserByEmail(email: string): Promise<UserRow | null> {
  const [rows] = await centralPool.execute<UserRow[]>(
    'SELECT * FROM users WHERE email = ? LIMIT 1',
    [email.toLowerCase().trim()]
  );
  return hydrateUserSecret(rows[0]);
}

async function findUserById(id: number): Promise<UserRow | null> {
  const [rows] = await centralPool.execute<UserRow[]>(
    'SELECT * FROM users WHERE id = ? LIMIT 1',
    [id]
  );
  return hydrateUserSecret(rows[0]);
}

async function getUserStatusById(userId: number): Promise<string | null> {
  const [rows] = await centralPool.execute<RowDataPacket[]>(
    'SELECT status FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  return rows[0] ? String(rows[0].status) : null;
}

async function getEnrichedUserById(id: number): Promise<UserRow | null> {
  const user = await findUserById(id);
  if (!user) return null;
  const profile = await getUserAppProfile(id);
  return {
    ...user,
    ai_tokens_balance: profile.ai_tokens_balance,
    cancel_at_period_end: profile.cancel_at_period_end,
    coins_balance: profile.coins_balance,
    storage_limit_bytes: profile.storage_limit_bytes,
    storage_used_bytes: profile.storage_used_bytes,
    stripe_customer_id: profile.stripe_customer_id,
    stripe_subscription_id: profile.stripe_subscription_id,
    subscription_period_end: profile.subscription_period_end,
    subscription_status: profile.subscription_status,
    subscription_tier: profile.subscription_tier,
  };
}

async function findUserByGoogleId(googleId: string): Promise<UserRow | null> {
  const [rows] = await centralPool.execute<UserRow[]>(
    'SELECT * FROM users WHERE google_id = ? LIMIT 1',
    [googleId]
  );
  return hydrateUserSecret(rows[0]);
}

async function findUserDuplicates(
  email: string,
  username: string
): Promise<{ emailExists: boolean; usernameExists: boolean }> {
  const [rows] = await centralPool.execute<UserRow[]>(
    'SELECT email, username FROM users WHERE email = ? OR username = ? LIMIT 2',
    [email.toLowerCase().trim(), username.trim()]
  );

  let emailExists = false;
  let usernameExists = false;
  for (const row of rows) {
    if (row.email.toLowerCase() === email.toLowerCase().trim()) {
      emailExists = true;
    }
    if (row.username.toLowerCase() === username.trim().toLowerCase()) {
      usernameExists = true;
    }
  }

  return { emailExists, usernameExists };
}

async function createUser(params: {
  avatarUrl?: string | null;
  email: string;
  enrolledVia?: 'admin_assigned' | 'auto_sso' | 'google_oauth' | 'seed' | 'self_register';
  googleEmail?: string | null;
  googleId?: string | null;
  language?: string;
  passwordHash?: string | null;
  registrationIp?: string | null;
  username: string;
}): Promise<UserRow> {
  const uuid = crypto.randomUUID();
  const cleanEmail = params.email.toLowerCase().trim();
  const cleanUsername = params.username.trim();
  const rawLang = typeof params.language === 'string' ? params.language.trim().toLowerCase() : '';
  const initialLanguage = rawLang && LANGUAGE_CODE_REGEX.test(rawLang) ? rawLang : DEFAULT_PREFERENCES.language;
  const targetApp = await getAppByCode(config.appCode || 'spriteboard');
  const enrolledVia = params.enrolledVia || (params.googleId ? 'google_oauth' : 'self_register');

  const conn = await centralPool.getConnection();
  let newUserId = 0;
  let createdRow: UserRow | null = null;
  try {
    await conn.beginTransaction();

    const [result] = await conn.execute<ResultSetHeader>(
      `INSERT INTO users (uuid, username, email, password_hash, google_id, google_email, avatar_url, registration_ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uuid,
        cleanUsername,
        cleanEmail,
        params.passwordHash || null,
        params.googleId || null,
        params.googleEmail || null,
        params.avatarUrl || null,
        params.registrationIp || null,
      ]
    );

    newUserId = result.insertId;

    if (targetApp) {
      await conn.execute(
        `INSERT IGNORE INTO user_apps (user_id, app_id, status, enrolled_via, first_access_at, last_access_at)
         VALUES (?, ?, 'active', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [newUserId, targetApp.id, enrolledVia]
      );

      await conn.execute(
        `INSERT IGNORE INTO user_roles (user_id, role_id, app_id)
         SELECT ?, id, ? FROM roles WHERE is_default = TRUE LIMIT 1`,
        [newUserId, targetApp.id]
      );
    }

    await conn.execute(
      `INSERT INTO user_preferences (user_id, theme, language, reduce_motion, high_contrast, extended_alerts)
       VALUES (?, 'system', ?, FALSE, FALSE, FALSE)
       ON DUPLICATE KEY UPDATE user_id = user_id`,
      [newUserId, initialLanguage]
    );

    const [rows] = await conn.execute<UserRow[]>(
      'SELECT * FROM users WHERE id = ? LIMIT 1',
      [newUserId]
    );

    await conn.commit();
    createdRow = rows[0] || null;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  if (!createdRow) {
    throw new Error('Failed to retrieve newly created user.');
  }

  await ensureUserAppProfile(newUserId);

  return createdRow;
}

async function updateUserPassword(
  userId: number,
  passwordHash: string
): Promise<void> {
  await centralPool.execute(
    'UPDATE users SET password_hash = ? WHERE id = ?',
    [passwordHash, userId]
  );
  try {
    const redis = getRedisClient();
    await redis.set(`user:session_revoked:${userId}`, Date.now(), 'EX', 7 * 24 * 3600);
  } catch {}
  await invalidateUserCache(userId);
}

async function linkGoogleAccount(
  userId: number,
  googleId: string,
  googleEmail: string
): Promise<void> {
  await centralPool.execute(
    'UPDATE users SET google_id = ?, google_email = ? WHERE id = ?',
    [googleId, googleEmail.toLowerCase().trim(), userId]
  );
  await invalidateUserCache(userId);
}

async function unlinkGoogleAccount(userId: number): Promise<void> {
  await centralPool.execute(
    'UPDATE users SET google_id = NULL, google_email = NULL WHERE id = ?',
    [userId]
  );
  await invalidateUserCache(userId);
}

async function updateUserLastLogin(
  userId: number,
  ip: string
): Promise<void> {
  await centralPool.execute(
    'UPDATE users SET last_login_ip = ?, last_login_at = CURRENT_TIMESTAMP WHERE id = ?',
    [ip, userId]
  );
}

async function generateUniqueUsername(preferred: string): Promise<string> {
  let base = preferred.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20);
  if (!base || base.length < 3) {
    base = 'user';
  }

  const [existing] = await centralPool.execute<RowDataPacket[]>(
    'SELECT username FROM users WHERE username = ? OR username LIKE ? LIMIT 50',
    [base, `${base}%`]
  );

  const existingSet = new Set(existing.map((r) => String(r.username).toLowerCase()));
  if (!existingSet.has(base)) {
    return base;
  }

  if (existingSet.size < 50) {
    for (let counter = 1; counter <= 100; counter++) {
      const suffix = String(counter);
      const candidate = `${base.slice(0, 30 - suffix.length)}${suffix}`;
      if (!existingSet.has(candidate)) {
        return candidate;
      }
    }
  }

  return `${base.slice(0, 23)}_${crypto.randomBytes(3).toString('hex')}`;
}

async function updateUsername(userId: number, newUsername: string): Promise<boolean> {
  const clean = newUsername.trim();
  const [existing] = await centralPool.execute<RowDataPacket[]>(
    'SELECT id FROM users WHERE username = ? AND id != ? LIMIT 1',
    [clean, userId]
  );
  if (existing.length > 0) {
    return false;
  }
  await centralPool.execute('UPDATE users SET username = ? WHERE id = ?', [clean, userId]);
  await invalidateUserCache(userId);
  return true;
}

async function updateUserEmail(userId: number, newEmail: string): Promise<boolean> {
  const clean = newEmail.toLowerCase().trim();
  const [existing] = await centralPool.execute<RowDataPacket[]>(
    'SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1',
    [clean, userId]
  );
  if (existing.length > 0) {
    return false;
  }
  await centralPool.execute('UPDATE users SET email = ? WHERE id = ?', [clean, userId]);
  await invalidateUserCache(userId);
  return true;
}

async function updateUserAvatar(userId: number, avatarUrl: string | null): Promise<void> {
  await centralPool.execute('UPDATE users SET avatar_url = ? WHERE id = ?', [avatarUrl, userId]);
  await invalidateUserCache(userId);
}

async function deleteUserPermanently(userId: number): Promise<boolean> {
  await invalidateUserCache(userId);
  try {
    const redis = getRedisClient();
    await redis.del(`user:prefs:${userId}`);
  } catch {}
  await appPool.execute('DELETE FROM purchases WHERE user_id = ?', [userId]);
  await appPool.execute('DELETE FROM subscriptions WHERE user_id = ?', [userId]);
  await appPool.execute('DELETE FROM user_app_profiles WHERE user_id = ?', [userId]);
  const [result] = await centralPool.execute<ResultSetHeader>('DELETE FROM users WHERE id = ?', [userId]);
  return result.affectedRows > 0;
}

async function getUserPreferences(userId: number): Promise<UserPreferences> {
  const cacheKey = `user:prefs:${userId}`;
  try {
    const redis = getRedisClient();
    const cachedRaw = await redis.get(cacheKey);
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw) as Partial<UserPreferences>;
      if (parsed && typeof parsed === 'object') {
        return {
          extended_alerts: Boolean(parsed.extended_alerts),
          high_contrast: Boolean(parsed.high_contrast),
          language: typeof parsed.language === 'string' && parsed.language ? parsed.language : DEFAULT_PREFERENCES.language,
          reduce_motion: Boolean(parsed.reduce_motion),
          theme: typeof parsed.theme === 'string' && ALLOWED_THEMES.has(parsed.theme) ? parsed.theme : DEFAULT_PREFERENCES.theme,
        };
      }
    }
  } catch {}

  const [rows] = await centralPool.execute<RowDataPacket[]>(
    'SELECT theme, language, reduce_motion, high_contrast, extended_alerts FROM user_preferences WHERE user_id = ? LIMIT 1',
    [userId]
  );

  const prefs: UserPreferences = rows.length === 0
    ? { ...DEFAULT_PREFERENCES }
    : {
        extended_alerts: Boolean(rows[0].extended_alerts),
        high_contrast: Boolean(rows[0].high_contrast),
        language: rows[0].language || DEFAULT_PREFERENCES.language,
        reduce_motion: Boolean(rows[0].reduce_motion),
        theme: rows[0].theme && ALLOWED_THEMES.has(String(rows[0].theme).toLowerCase())
          ? String(rows[0].theme).toLowerCase()
          : DEFAULT_PREFERENCES.theme,
      };

  try {
    const redis = getRedisClient();
    await redis.set(cacheKey, JSON.stringify(prefs), 'EX', 300);
  } catch {}

  return prefs;
}

async function updateUserPreferences(
  userId: number,
  updates: Partial<UserPreferences>
): Promise<UserPreferences> {
  const current = await getUserPreferences(userId);
  const rawTheme = typeof updates.theme === 'string' ? updates.theme.trim().toLowerCase() : '';
  const rawLang = typeof updates.language === 'string' ? updates.language.trim().toLowerCase() : '';

  const next: UserPreferences = {
    extended_alerts: updates.extended_alerts !== undefined ? Boolean(updates.extended_alerts) : current.extended_alerts,
    high_contrast: updates.high_contrast !== undefined ? Boolean(updates.high_contrast) : current.high_contrast,
    language: rawLang && LANGUAGE_CODE_REGEX.test(rawLang) ? rawLang : current.language,
    reduce_motion: updates.reduce_motion !== undefined ? Boolean(updates.reduce_motion) : current.reduce_motion,
    theme: rawTheme && ALLOWED_THEMES.has(rawTheme) ? rawTheme : current.theme,
  };

  if (
    next.extended_alerts === current.extended_alerts &&
    next.high_contrast === current.high_contrast &&
    next.language === current.language &&
    next.reduce_motion === current.reduce_motion &&
    next.theme === current.theme
  ) {
    return current;
  }

  await centralPool.execute(
    `INSERT INTO user_preferences (user_id, theme, language, reduce_motion, high_contrast, extended_alerts)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       theme = VALUES(theme),
       language = VALUES(language),
       reduce_motion = VALUES(reduce_motion),
       high_contrast = VALUES(high_contrast),
       extended_alerts = VALUES(extended_alerts)`,
    [
      userId,
      next.theme,
      next.language,
      next.reduce_motion,
      next.high_contrast,
      next.extended_alerts,
    ]
  );

  try {
    const redis = getRedisClient();
    await redis.set(`user:prefs:${userId}`, JSON.stringify(next), 'EX', 300);
  } catch {}

  return next;
}

async function enableUser2FA(userId: number, secret: string, backupCodes: string[]): Promise<boolean> {
  const hashedCodes = backupCodes.map(hashBackupCode);
  const encryptedSecret = encryptTotpSecret(secret);
  const [result] = await centralPool.execute<ResultSetHeader>(
    'UPDATE users SET two_factor_enabled = 1, two_factor_secret = ?, two_factor_recovery_codes = ? WHERE id = ?',
    [encryptedSecret, JSON.stringify(hashedCodes), userId]
  );
  await invalidateUserCache(userId);
  return result.affectedRows > 0;
}

async function disableUser2FA(userId: number): Promise<boolean> {
  const [result] = await centralPool.execute<ResultSetHeader>(
    'UPDATE users SET two_factor_enabled = 0, two_factor_secret = NULL, two_factor_recovery_codes = NULL WHERE id = ?',
    [userId]
  );
  await invalidateUserCache(userId);
  return result.affectedRows > 0;
}

async function getUser2FASecret(userId: number): Promise<{
  two_factor_enabled: boolean;
  two_factor_recovery_codes: string | null;
  two_factor_secret: string | null;
} | null> {
  const [rows] = await centralPool.execute<RowDataPacket[]>(
    'SELECT two_factor_enabled, two_factor_secret, two_factor_recovery_codes FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  if (rows.length === 0) return null;
  const rawSecret = rows[0].two_factor_secret ? String(rows[0].two_factor_secret) : null;
  return {
    two_factor_enabled: Boolean(rows[0].two_factor_enabled),
    two_factor_recovery_codes: rows[0].two_factor_recovery_codes || null,
    two_factor_secret: rawSecret ? (decryptTotpSecret(rawSecret) || null) : null,
  };
}

async function verifyAndConsumeBackupCode(userId: number, inputCode: string): Promise<boolean> {
  const conn = await centralPool.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.execute<RowDataPacket[]>(
      'SELECT two_factor_recovery_codes FROM users WHERE id = ? FOR UPDATE',
      [userId]
    );

    if (rows.length === 0 || !rows[0].two_factor_recovery_codes) {
      await conn.rollback();
      return false;
    }

    let codes: string[] = [];
    try {
      codes = JSON.parse(rows[0].two_factor_recovery_codes);
    } catch {
      await conn.rollback();
      return false;
    }

    const hashed = hashBackupCode(inputCode);
    const index = codes.indexOf(hashed);
    if (index === -1) {
      await conn.rollback();
      return false;
    }

    codes.splice(index, 1);
    await conn.execute(
      'UPDATE users SET two_factor_recovery_codes = ? WHERE id = ?',
      [JSON.stringify(codes), userId]
    );

    await conn.commit();
    await invalidateUserCache(userId);
    return true;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function verifyCurrentPassword(
  userId: number,
  password: string
): Promise<{ error?: string; hasPassword: boolean; success: boolean }> {
  const user = await findUserById(userId);
  if (!user) {
    return { error: 'User not found.', hasPassword: false, success: false };
  }
  if (!user.password_hash) {
    return { error: 'No password is configured for this account.', hasPassword: false, success: false };
  }
  const isMatch = await verifyPassword(password, user.password_hash);
  if (!isMatch) {
    return { error: 'Incorrect current password.', hasPassword: true, success: false };
  }
  return { hasPassword: true, success: true };
}

export {
  DEFAULT_PREFERENCES,
  createUser,
  deleteUserPermanently,
  disableUser2FA,
  enableUser2FA,
  ensureUserAppProfile,
  findUserByEmail,
  findUserByGoogleId,
  findUserById,
  findUserDuplicates,
  generateUniqueUsername,
  getEnrichedUserById,
  getUser2FASecret,
  getUserAppProfile,
  getUserPreferences,
  getUserStatusById,
  invalidateUserCache,
  linkGoogleAccount,
  unlinkGoogleAccount,
  updateUserAvatar,
  updateUserEmail,
  updateUserLastLogin,
  updateUserPassword,
  updateUserPreferences,
  updateUsername,
  verifyAndConsumeBackupCode,
  verifyCurrentPassword
};

export type {
  UserAppProfileRow,
  UserPreferences,
  UserRow
};
