import crypto from 'crypto';
import { pool } from '../config/database.config.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

type UserRole = 'admin' | 'moderator' | 'superadmin';
type UserStatus = 'active' | 'disabled' | 'suspended';
type RegistrationRequestStatus = 'approved' | 'pending' | 'rejected';

interface UserRow extends RowDataPacket {
  created_at: string;
  email: string;
  id: number;
  password_hash: string;
  role: UserRole;
  status: UserStatus;
  username: string;
  uuid: string;
}

interface RegistrationRequestRow extends RowDataPacket {
  created_at: string;
  email: string;
  id: number;
  password_hash: string;
  request_ip: string | null;
  requested_role: UserRole;
  review_note: string | null;
  reviewed_at: string | null;
  reviewed_by: number | null;
  status: RegistrationRequestStatus;
  username: string;
  uuid: string;
}

interface PublicUser {
  created_at: string;
  email: string;
  id: number;
  role: UserRole;
  status: UserStatus;
  username: string;
  uuid: string;
}

interface PublicRegistrationRequest {
  created_at: string;
  email: string;
  id: number;
  requested_role: UserRole;
  status: RegistrationRequestStatus;
  username: string;
  uuid: string;
}

interface RegisterInput {
  email: unknown;
  ip?: string | null;
  password: unknown;
  username: unknown;
}

interface LoginInput {
  email: unknown;
  ip?: string | null;
  password: unknown;
}

class AuthServiceError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(message: string, code: string, status = 400) {
    super(message);
    this.name = 'AuthServiceError';
    this.code = code;
    this.status = status;
  }
}

const ALLOWED_ROLES: ReadonlySet<UserRole> = new Set(['superadmin', 'admin', 'moderator']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,50}$/;

function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
    });
  });
}

function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      resolve(false);
      return;
    }
    const [, salt, keyHex] = parts;
    const expectedBuffer = Buffer.from(keyHex, 'hex');
    crypto.scrypt(password, salt, expectedBuffer.length, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      if (derivedKey.length !== expectedBuffer.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(derivedKey, expectedBuffer));
    });
  });
}

function toPublicUser(row: UserRow): PublicUser {
  return {
    created_at: row.created_at,
    email: row.email,
    id: row.id,
    role: row.role,
    status: row.status,
    username: row.username,
    uuid: row.uuid,
  };
}

function toPublicRegistrationRequest(row: RegistrationRequestRow): PublicRegistrationRequest {
  return {
    created_at: row.created_at,
    email: row.email,
    id: row.id,
    requested_role: row.requested_role,
    status: row.status,
    username: row.username,
    uuid: row.uuid,
  };
}

async function submitRegistrationRequest(input: RegisterInput): Promise<PublicRegistrationRequest> {
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';

  if (!USERNAME_PATTERN.test(username)) {
    throw new AuthServiceError(
      'Username must be 3-50 characters and contain only letters, numbers, dots, underscores, or hyphens.',
      'INVALID_USERNAME',
      400
    );
  }

  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new AuthServiceError('Invalid email address.', 'INVALID_EMAIL', 400);
  }

  if (password.length < 8 || password.length > 128) {
    throw new AuthServiceError('Password must be between 8 and 128 characters.', 'INVALID_PASSWORD', 400);
  }

  const [existingUsers] = await pool.execute<RowDataPacket[]>(
    'SELECT email, username FROM users WHERE email = ? OR username = ? LIMIT 1',
    [email, username]
  );

  if (existingUsers.length > 0) {
    const existing = existingUsers[0];
    if (String(existing.email || '').toLowerCase() === email) {
      throw new AuthServiceError('An account with this email already exists.', 'EMAIL_TAKEN', 409);
    }
    throw new AuthServiceError('This username is already taken.', 'USERNAME_TAKEN', 409);
  }

  const [pendingRequests] = await pool.execute<RowDataPacket[]>(
    'SELECT email, username FROM registration_requests WHERE status = ? AND (email = ? OR username = ?) LIMIT 1',
    ['pending', email, username]
  );

  if (pendingRequests.length > 0) {
    throw new AuthServiceError(
      'A registration request for this email or username is already pending approval.',
      'REQUEST_ALREADY_PENDING',
      409
    );
  }

  const uuid = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  const clientIp = input.ip || null;

  const [result] = await pool.execute<ResultSetHeader>(
    'INSERT INTO registration_requests (uuid, username, email, password_hash, requested_role, status, request_ip) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [uuid, username, email, passwordHash, 'moderator', 'pending', clientIp]
  );

  const [rows] = await pool.execute<RegistrationRequestRow[]>(
    'SELECT id, uuid, username, email, password_hash, requested_role, status, reviewed_by, reviewed_at, review_note, request_ip, created_at FROM registration_requests WHERE id = ? LIMIT 1',
    [result.insertId]
  );

  if (rows.length === 0) {
    throw new AuthServiceError('Failed to submit registration request.', 'CREATE_FAILED', 500);
  }

  return toPublicRegistrationRequest(rows[0]);
}

async function approveRegistrationRequest(
  requestUuid: string,
  reviewerId: number | null,
  assignedRole: UserRole = 'moderator'
): Promise<PublicUser> {
  const role: UserRole = ALLOWED_ROLES.has(assignedRole) ? assignedRole : 'moderator';
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [requestRows] = await conn.execute<RegistrationRequestRow[]>(
      'SELECT id, uuid, username, email, password_hash, requested_role, status, request_ip, created_at FROM registration_requests WHERE uuid = ? LIMIT 1 FOR UPDATE',
      [requestUuid]
    );

    if (requestRows.length === 0) {
      throw new AuthServiceError('Registration request not found.', 'REQUEST_NOT_FOUND', 404);
    }

    const request = requestRows[0];
    if (request.status !== 'pending') {
      throw new AuthServiceError('Registration request has already been processed.', 'REQUEST_ALREADY_PROCESSED', 409);
    }

    const userUuid = crypto.randomUUID();
    const [insertResult] = await conn.execute<ResultSetHeader>(
      'INSERT INTO users (uuid, username, email, password_hash, role, status, registration_ip) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [userUuid, request.username, request.email, request.password_hash, role, 'active', request.request_ip]
    );

    await conn.execute<ResultSetHeader>(
      'UPDATE registration_requests SET status = ?, requested_role = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ?',
      ['approved', role, reviewerId, request.id]
    );

    const [userRows] = await conn.execute<UserRow[]>(
      'SELECT id, uuid, username, email, password_hash, role, status, created_at FROM users WHERE id = ? LIMIT 1',
      [insertResult.insertId]
    );

    await conn.commit();

    if (userRows.length === 0) {
      throw new AuthServiceError('Failed to load approved user.', 'CREATE_FAILED', 500);
    }

    return toPublicUser(userRows[0]);
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function rejectRegistrationRequest(
  requestUuid: string,
  reviewerId: number | null,
  reviewNote = ''
): Promise<void> {
  const [result] = await pool.execute<ResultSetHeader>(
    'UPDATE registration_requests SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, review_note = ? WHERE uuid = ? AND status = ?',
    ['rejected', reviewerId, reviewNote.trim() || null, requestUuid, 'pending']
  );

  if (result.affectedRows === 0) {
    throw new AuthServiceError('Pending registration request not found.', 'REQUEST_NOT_FOUND', 404);
  }
}

async function loginUser(input: LoginInput): Promise<PublicUser> {
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';

  if (!email || !password) {
    throw new AuthServiceError('Email and password are required.', 'MISSING_CREDENTIALS', 400);
  }

  const [rows] = await pool.execute<UserRow[]>(
    'SELECT id, uuid, username, email, password_hash, role, status, created_at FROM users WHERE email = ? LIMIT 1',
    [email]
  );

  if (rows.length === 0) {
    const [requestRows] = await pool.execute<RegistrationRequestRow[]>(
      'SELECT id, uuid, username, email, password_hash, requested_role, status, created_at FROM registration_requests WHERE email = ? ORDER BY created_at DESC, id DESC LIMIT 1',
      [email]
    );

    if (requestRows.length > 0) {
      const latestRequest = requestRows[0];
      const matchesRequestPassword = await verifyPassword(password, latestRequest.password_hash);
      if (matchesRequestPassword) {
        if (latestRequest.status === 'pending') {
          throw new AuthServiceError(
            'Your registration request is pending approval.',
            'REQUEST_PENDING',
            403
          );
        }
        if (latestRequest.status === 'rejected') {
          throw new AuthServiceError(
            'Your registration request was rejected.',
            'REQUEST_REJECTED',
            403
          );
        }
      }
    }

    throw new AuthServiceError('Invalid email or password.', 'INVALID_CREDENTIALS', 401);
  }

  const user = rows[0];
  const passwordMatches = await verifyPassword(password, user.password_hash);
  if (!passwordMatches) {
    throw new AuthServiceError('Invalid email or password.', 'INVALID_CREDENTIALS', 401);
  }

  if (user.status !== 'active') {
    throw new AuthServiceError('This account is not active.', 'ACCOUNT_INACTIVE', 403);
  }

  await pool.execute<ResultSetHeader>(
    'UPDATE users SET last_login_ip = ?, last_login_at = CURRENT_TIMESTAMP WHERE id = ?',
    [input.ip || null, user.id]
  );

  return toPublicUser(user);
}

export {
  approveRegistrationRequest,
  AuthServiceError,
  loginUser,
  rejectRegistrationRequest,
  submitRegistrationRequest
};

export type {
  LoginInput,
  PublicRegistrationRequest,
  PublicUser,
  RegisterInput,
  RegistrationRequestStatus,
  UserRole,
  UserStatus
};
