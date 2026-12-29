import { checkDatabaseHealth } from '../config/database.config.js';
import { checkRedisHealth } from '../config/redis.config.js';
import { type Request, type Response, Router } from 'express';

function createHealthRouter(getIsShuttingDown: () => boolean): Router {
  const router = Router();

  router.get('/api/health', (_req: Request, res: Response) => {
    if (getIsShuttingDown()) {
      res.status(503).json({
        app: 'BoardAppAdmin',
        ok: false,
        status: 'shutting_down',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
      });
      return;
    }

    res.status(200).json({
      app: 'BoardAppAdmin',
      ok: true,
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
  });

  router.get('/api/ready', async (_req: Request, res: Response) => {
    if (getIsShuttingDown()) {
      res.status(503).json({
        app: 'BoardAppAdmin',
        ok: false,
        status: 'shutting_down',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
      });
      return;
    }

    const [database, redis] = await Promise.all([
      checkDatabaseHealth(),
      checkRedisHealth(),
    ]);
    const ready = database.ok && redis;

    res.status(ready ? 200 : 503).json({
      app: 'BoardAppAdmin',
      checks: {
        database,
        redis,
      },
      ok: ready,
      status: ready ? 'ready' : 'degraded',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
  });

  router.get('/robots.txt', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.type('text/plain; charset=utf-8').send('User-agent: *\nDisallow: /\n');
  });

  return router;
}

export {
  createHealthRouter
};
