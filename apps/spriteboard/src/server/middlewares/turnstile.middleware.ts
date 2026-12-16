import { config } from '../config/env.config.js';
import { createTurnstileMiddleware } from '@boardstack/shared/server';
import { is2FALoginTicketConsumed, verify2FALoginTicket } from '../services/two-factor.service.js';

const requireTurnstile = createTurnstileMiddleware({
  appUrl: config.appUrl,
  enabled: config.turnstile.enabled,
  is2FALoginTicketValid: async (ticket: string) => {
    const validUserId = verify2FALoginTicket(ticket);
    if (!validUserId) {
      return false;
    }
    return !(await is2FALoginTicketConsumed(ticket));
  },
  secretKey: config.turnstile.secretKey,
  trustCloudflare: config.trustCloudflare,
});

export {
  requireTurnstile
};
