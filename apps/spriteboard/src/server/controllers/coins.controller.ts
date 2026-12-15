import {
  CoinsError,
  confirmCoinPayment,
  createCoinPaymentIntent,
  getCoinPackagesConfig,
  getCoinShopConfig,
  getUserCoinsBalance,
  getUserPixelLimitInfo,
  purchaseContentPack,
  purchaseGadgetPack,
  purchaseHqShield,
  purchasePixelLimitPack,
} from '../services/coins.service.js';
import { getValidatedCurrentUser } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';
import { updateActiveAccountInSession } from '../services/auth.service.js';

function handleCoinsError(res: Response, error: unknown, context: string): void {
  if (error instanceof CoinsError) {
    res.status(error.statusCode).json({
      code: error.code,
      error: error.message,
      ok: false,
    });
    return;
  }
  logger.app.error(`[Coins] ${context}:`, error);
  res.status(500).json({
    code: 'INTERNAL_ERROR',
    error: 'Unexpected coins operation failure.',
    ok: false,
  });
}

async function getCoinPackagesHandler(_req: Request, res: Response): Promise<void> {
  const data = getCoinPackagesConfig();
  res.status(200).json({
    ...data,
    ok: true,
  });
}

async function getCoinShopHandler(req: Request, res: Response): Promise<void> {
  try {
    const shopConfig = getCoinShopConfig();
    const user = await getValidatedCurrentUser(req);
    if (!user) {
      res.status(200).json({
        ...shopConfig,
        gadgets: {},
        myAllianceHasHq: false,
        myAllianceName: null,
        myAllianceShield: null,
        ok: true,
        unlockedItems: [],
      });
      return;
    }
    const userInfo = await getUserPixelLimitInfo(user.id);
    res.status(200).json({
      ...shopConfig,
      ...userInfo,
      ok: true,
    });
  } catch (error) {
    handleCoinsError(res, error, 'Failed to load coin shop');
  }
}

async function getCoinsBalanceHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const coinsBalance = await getUserCoinsBalance(user.id);
    res.status(200).json({
      coins_balance: coinsBalance,
      coinsBalance,
      ok: true,
    });
  } catch (error) {
    handleCoinsError(res, error, 'Failed to fetch coins balance');
  }
}

async function purchasePixelLimitHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }

    const result = await purchasePixelLimitPack(user.id, req.body?.packId);
    updateActiveAccountInSession(res, req, {
      coins_balance: result.coinsBalance,
    });

    res.status(200).json({
      ...result,
      coins_balance: result.coinsBalance,
      ok: true,
    });
  } catch (error) {
    handleCoinsError(res, error, 'Failed to purchase pixel limit pack');
  }
}

async function createCoinIntentHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const result = await createCoinPaymentIntent(user.id, user.email, req.body?.packageId);
    res.status(200).json({
      ...result,
      ok: true,
      success: true,
    });
  } catch (error) {
    handleCoinsError(res, error, 'Failed to create coin payment intent');
  }
}

async function confirmCoinPaymentHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const paymentIntentId = typeof req.body?.paymentIntentId === 'string'
      ? req.body.paymentIntentId.trim()
      : '';
    if (!paymentIntentId) {
      res.status(400).json({
        code: 'INVALID_PAYMENT_INTENT',
        error: 'PaymentIntent ID is required.',
        ok: false,
      });
      return;
    }

    const result = await confirmCoinPayment(user.id, paymentIntentId);
    updateActiveAccountInSession(res, req, {
      coins_balance: result.coinsBalance,
    });

    res.status(200).json({
      ...result,
      ok: true,
      success: true,
    });
  } catch (error) {
    handleCoinsError(res, error, 'Failed to confirm coin payment');
  }
}

async function purchaseContentPackHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }

    const result = await purchaseContentPack(user.id, req.body?.packId);
    updateActiveAccountInSession(res, req, {
      coins_balance: result.coinsBalance,
    });

    res.status(200).json({
      ...result,
      coins_balance: result.coinsBalance,
      ok: true,
    });
  } catch (error) {
    handleCoinsError(res, error, 'Failed to purchase content pack');
  }
}

async function purchaseGadgetPackHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }

    const result = await purchaseGadgetPack(user.id, req.body?.gadgetId);
    updateActiveAccountInSession(res, req, {
      coins_balance: result.coinsBalance,
    });

    res.status(200).json({
      ...result,
      coins_balance: result.coinsBalance,
      ok: true,
    });
  } catch (error) {
    handleCoinsError(res, error, 'Failed to purchase gadget pack');
  }
}

async function purchaseHqShieldHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }

    const result = await purchaseHqShield(user.id);
    updateActiveAccountInSession(res, req, {
      coins_balance: result.coinsBalance,
    });

    res.status(200).json({
      ...result,
      coins_balance: result.coinsBalance,
      ok: true,
    });
  } catch (error) {
    handleCoinsError(res, error, 'Failed to activate HQ shield');
  }
}

export {
  confirmCoinPaymentHandler,
  createCoinIntentHandler,
  getCoinPackagesHandler,
  getCoinShopHandler,
  getCoinsBalanceHandler,
  purchaseContentPackHandler,
  purchaseGadgetPackHandler,
  purchaseHqShieldHandler,
  purchasePixelLimitHandler,
};
