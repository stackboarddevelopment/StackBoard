import { deleteCacheKeys, getCachedJson, setCachedJson } from './cache.service.js';
import { pool } from '../config/database.config.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { UserRole } from './auth.service.js';

interface PermissionDefinition {
  code: string;
  description: string;
  module: string;
}

interface PermissionRecord extends PermissionDefinition {
  id: number;
}

interface PermissionsMatrixResult {
  permissions: PermissionRecord[];
  role_permissions: Record<UserRole, string[]>;
}

const PERMISSIONS_CATALOG: readonly PermissionDefinition[] = [
  { code: 'raffles.read', description: 'View raffles list and details', module: 'raffles' },
  { code: 'raffles.create', description: 'Create new raffles', module: 'raffles' },
  { code: 'raffles.update', description: 'Edit existing raffles', module: 'raffles' },
  { code: 'raffles.delete', description: 'Delete raffles without paid orders', module: 'raffles' },
  { code: 'raffles.upload_photo', description: 'Upload raffle images to AWS S3', module: 'raffles' },
  { code: 'raffles.draw_winner', description: 'Run random winner draw (Ruletazo)', module: 'raffles' },
  { code: 'bank_accounts.read', description: 'View bank accounts', module: 'bank_accounts' },
  { code: 'bank_accounts.create', description: 'Create bank accounts', module: 'bank_accounts' },
  { code: 'bank_accounts.update', description: 'Edit bank accounts and saturation status', module: 'bank_accounts' },
  { code: 'bank_accounts.delete', description: 'Delete bank accounts', module: 'bank_accounts' },
  { code: 'orders.read', description: 'View raffle orders and payments', module: 'orders' },
  { code: 'orders.review', description: 'Approve, mark attention, or release orders', module: 'orders' },
  { code: 'orders.view_receipt', description: 'Inspect private payment receipt files', module: 'orders' },
  { code: 'users.read', description: 'View admin users list', module: 'users' },
  { code: 'users.manage', description: 'Update user roles and account status', module: 'users' },
  { code: 'registration_requests.read', description: 'View pending and historical registration requests', module: 'users' },
  { code: 'registration_requests.review', description: 'Approve or reject registration requests', module: 'users' },
  { code: 'permissions.read', description: 'View roles and permissions matrix', module: 'permissions' },
  { code: 'permissions.manage', description: 'Assign or revoke permissions per role', module: 'permissions' },
  { code: 'audit.read', description: 'View unified system, web, and desktop audit logs', module: 'audit' },
  { code: 'backups.read', description: 'View database backup history and schedule settings', module: 'backups' },
  { code: 'backups.manage', description: 'Run manual backups, download, delete, and configure automatic backups', module: 'backups' },
];

const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, readonly string[]> = {
  admin: [
    'raffles.read',
    'raffles.create',
    'raffles.update',
    'raffles.upload_photo',
    'raffles.draw_winner',
    'bank_accounts.read',
    'bank_accounts.create',
    'bank_accounts.update',
    'orders.read',
    'orders.review',
    'orders.view_receipt',
    'registration_requests.read',
    'audit.read',
  ],
  moderator: [
    'raffles.read',
    'bank_accounts.read',
    'orders.read',
    'orders.review',
    'orders.view_receipt',
  ],
  superadmin: PERMISSIONS_CATALOG.map((p) => p.code),
};

const REQUIRED_SUPERADMIN_CODES = ['permissions.read', 'permissions.manage', 'users.read', 'users.manage'];
const VALID_ROLES: readonly UserRole[] = ['superadmin', 'admin', 'moderator'];

function roleCacheKey(role: UserRole): string {
  return `rbac:role:${role}`;
}

async function ensureDefaultPermissionsSeeded(): Promise<void> {
  for (const perm of PERMISSIONS_CATALOG) {
    await pool.execute<ResultSetHeader>(
      'INSERT INTO permissions (code, module, description) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE module = VALUES(module), description = VALUES(description)',
      [perm.code, perm.module, perm.description]
    );
  }

  const [permRows] = await pool.execute<Array<RowDataPacket & { code: string; id: number }>>(
    'SELECT id, code FROM permissions'
  );
  const codeToId = new Map<string, number>();
  for (const row of permRows) {
    codeToId.set(row.code, Number(row.id));
  }

  const [existingCountRows] = await pool.execute<Array<RowDataPacket & { total: number }>>(
    'SELECT COUNT(*) AS total FROM role_permissions'
  );
  const shouldSeedAllRoles = Number(existingCountRows[0]?.total || 0) === 0;

  if (shouldSeedAllRoles) {
    for (const role of VALID_ROLES) {
      for (const code of DEFAULT_ROLE_PERMISSIONS[role]) {
        const permId = codeToId.get(code);
        if (permId) {
          await pool.execute<ResultSetHeader>(
            'INSERT IGNORE INTO role_permissions (role, permission_id) VALUES (?, ?)',
            [role, permId]
          );
        }
      }
    }
  } else {
    for (const code of PERMISSIONS_CATALOG.map((p) => p.code)) {
      const permId = codeToId.get(code);
      if (permId) {
        await pool.execute<ResultSetHeader>(
          'INSERT IGNORE INTO role_permissions (role, permission_id) VALUES (?, ?)',
          ['superadmin', permId]
        );
      }
    }
  }

  await deleteCacheKeys(...VALID_ROLES.map(roleCacheKey));
}

async function getPermissionsForRole(role: UserRole): Promise<string[]> {
  if (!VALID_ROLES.includes(role)) return [];
  const cacheKey = roleCacheKey(role);
  const cached = await getCachedJson<string[]>(cacheKey);
  if (Array.isArray(cached)) {
    return cached;
  }

  const [rows] = await pool.execute<Array<RowDataPacket & { code: string }>>(
    `SELECT p.code
     FROM role_permissions rp
     INNER JOIN permissions p ON p.id = rp.permission_id
     WHERE rp.role = ?
     ORDER BY p.code ASC`,
    [role]
  );

  const codes = rows.map((row) => String(row.code));
  await setCachedJson(cacheKey, codes, 120);
  return codes;
}

async function roleHasPermission(role: UserRole, permissionCode: string): Promise<boolean> {
  const codes = await getPermissionsForRole(role);
  return codes.includes(permissionCode);
}

async function listAllPermissionsWithRoles(): Promise<PermissionsMatrixResult> {
  const [permRows] = await pool.execute<Array<RowDataPacket & PermissionRecord>>(
    'SELECT id, code, module, description FROM permissions ORDER BY module ASC, code ASC'
  );
  const [linkRows] = await pool.execute<Array<RowDataPacket & { code: string; role: UserRole }>>(
    `SELECT rp.role, p.code
     FROM role_permissions rp
     INNER JOIN permissions p ON p.id = rp.permission_id
     ORDER BY p.code ASC`
  );

  const roleMap: Record<UserRole, string[]> = {
    admin: [],
    moderator: [],
    superadmin: [],
  };

  for (const row of linkRows) {
    if (roleMap[row.role]) {
      roleMap[row.role].push(row.code);
    }
  }

  return {
    permissions: permRows.map((r) => ({
      code: r.code,
      description: r.description,
      id: Number(r.id),
      module: r.module,
    })),
    role_permissions: roleMap,
  };
}

async function setPermissionsForRole(role: UserRole, rawCodes: unknown): Promise<string[]> {
  if (!VALID_ROLES.includes(role)) {
    throw new Error('INVALID_ROLE');
  }
  const requested = Array.isArray(rawCodes)
    ? rawCodes.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).map((c) => c.trim())
    : [];

  const finalSet = new Set<string>(requested);
  if (role === 'superadmin') {
    for (const reqCode of REQUIRED_SUPERADMIN_CODES) {
      finalSet.add(reqCode);
    }
  }

  const [permRows] = await pool.execute<Array<RowDataPacket & { code: string; id: number }>>(
    'SELECT id, code FROM permissions'
  );
  const validIds: number[] = [];
  const validCodes: string[] = [];
  for (const row of permRows) {
    if (finalSet.has(row.code)) {
      validIds.push(Number(row.id));
      validCodes.push(row.code);
    }
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute<ResultSetHeader>('DELETE FROM role_permissions WHERE role = ?', [role]);
    if (validIds.length > 0) {
      const placeholders = validIds.map(() => '(?, ?)').join(', ');
      const params: Array<number | string> = [];
      for (const permId of validIds) {
        params.push(role, permId);
      }
      await conn.execute<ResultSetHeader>(
        `INSERT INTO role_permissions (role, permission_id) VALUES ${placeholders}`,
        params
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await deleteCacheKeys(roleCacheKey(role));
  return validCodes.sort();
}

export {
  ensureDefaultPermissionsSeeded,
  getPermissionsForRole,
  listAllPermissionsWithRoles,
  PERMISSIONS_CATALOG,
  roleHasPermission,
  setPermissionsForRole
};

export type {
  PermissionDefinition,
  PermissionRecord,
  PermissionsMatrixResult
};
