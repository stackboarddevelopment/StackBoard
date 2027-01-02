import { AuthServiceError, loginUser, submitRegistrationRequest } from '../services/auth.service.js';
import {
  createAuthSession,
  extractBearerToken,
  revokeAuthSession,
  SESSION_TTL_SECONDS,
} from '../middlewares/auth.middleware.js';
import { getClientIp } from '../utils/ip.util.js';
import { getPermissionsForRole } from '../services/permission.service.js';
import type { PublicUser } from '../services/auth.service.js';
import { recordAuditLog } from '../services/audit.service.js';
import type { Request, Response } from 'express';

function handleAuthError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof AuthServiceError) {
    res.status(error.status).json({
      code: error.code,
      error: error.message,
      ok: false,
    });
    return;
  }
  res.status(500).json({
    code: 'INTERNAL_SERVER_ERROR',
    error: fallbackMessage,
    ok: false,
  });
}

async function handleRegister(req: Request, res: Response): Promise<void> {
  try {
    const ip = getClientIp(req);
    const requestRecord = await submitRegistrationRequest({
      email: req.body?.email,
      ip,
      password: req.body?.password,
      username: req.body?.username,
    });
    await recordAuditLog({
      action: 'auth.register_request',
      actorLabel: requestRecord.email,
      actorType: 'admin',
      entityId: requestRecord.uuid,
      entityType: 'registration_request',
      ipAddress: ip,
      metadata: { username: requestRecord.username },
      source: 'desktop',
    });
    res.status(202).json({
      code: 'REGISTRATION_REQUEST_SENT',
      ok: true,
      pending: true,
      request: requestRecord,
    });
  } catch (error) {
    handleAuthError(res, error, 'Failed to submit registration request.');
  }
}

async function handleLogin(req: Request, res: Response): Promise<void> {
  try {
    const ip = getClientIp(req);
    const user = await loginUser({
      email: req.body?.email,
      ip,
      password: req.body?.password,
    });
    const token = await createAuthSession(user);
    const permissions = await getPermissionsForRole(user.role);
    await recordAuditLog({
      action: 'auth.login',
      actorId: user.id,
      actorLabel: user.email,
      actorType: 'admin',
      entityId: user.uuid,
      entityType: 'user',
      ipAddress: ip,
      metadata: { role: user.role },
      source: 'desktop',
    });
    res.status(200).json({
      expires_in_seconds: SESSION_TTL_SECONDS,
      ok: true,
      permissions,
      token,
      user,
    });
  } catch (error) {
    handleAuthError(res, error, 'Failed to sign in.');
  }
}

async function handleMe(req: Request, res: Response): Promise<void> {
  const authUser = (req as any).authUser as PublicUser | undefined;
  if (!authUser) {
    res.status(401).json({
      code: 'UNAUTHORIZED',
      error: 'Authentication required.',
      ok: false,
    });
    return;
  }
  const permissions = await getPermissionsForRole(authUser.role);
  res.status(200).json({
    expires_in_seconds: SESSION_TTL_SECONDS,
    ok: true,
    permissions,
    user: authUser,
  });
}

async function handleLogout(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).authUser as PublicUser | undefined;
    const token = extractBearerToken(req);
    if (token) {
      await revokeAuthSession(token);
    }
    if (authUser) {
      await recordAuditLog({
        action: 'auth.logout',
        actorId: authUser.id,
        actorLabel: authUser.email,
        actorType: 'admin',
        entityId: authUser.uuid,
        entityType: 'user',
        ipAddress: getClientIp(req),
        source: 'desktop',
      });
    }
    res.status(200).json({ ok: true });
  } catch {
    res.status(200).json({ ok: true });
  }
}

export {
  handleLogin,
  handleLogout,
  handleMe,
  handleRegister
};
