import Stripe from 'stripe';

const stripeClients = new Map<string, Stripe>();

function getSharedStripeClient(secretKey: string): Stripe {
  const trimmed = String(secretKey || '').trim();
  if (!trimmed) {
    throw new Error('Stripe secret key is not configured.');
  }
  const existing = stripeClients.get(trimmed);
  if (existing) {
    return existing;
  }
  const client = new Stripe(trimmed);
  stripeClients.set(trimmed, client);
  return client;
}

export {
  getSharedStripeClient
};
