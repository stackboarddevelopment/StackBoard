import type { Request, Response } from 'express';
import { sendSuccess } from '../utils/response.util.js';
import type { ValidatedAdminSession } from '../middlewares/auth.middleware.js';

function getAdminSession(req: Request): ValidatedAdminSession {
  return (req as any).adminSession as ValidatedAdminSession;
}

async function getAdminContextHandler(req: Request, res: Response): Promise<void> {
  const session = getAdminSession(req);
  sendSuccess(res, { adminContext: session.adminContext });
}

export {
  getAdminContextHandler
};
