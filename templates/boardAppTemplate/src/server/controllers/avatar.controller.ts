import { generateAvatarSvg } from '../services/avatar.service.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';

function handleAvatarRequest(req: Request, res: Response): void {
  try {
    const rawName = String(req.query.name || 'User');
    const size = Number(req.query.size) || 80;
    const svg = generateAvatarSvg(rawName, size);

    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.status(200).send(svg);
  } catch (err) {
    logger.app.error('Error generating avatar SVG:', err);
    res.status(500).send('<svg></svg>');
  }
}

export {
  handleAvatarRequest
};
