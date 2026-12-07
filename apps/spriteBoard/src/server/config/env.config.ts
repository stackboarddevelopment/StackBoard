interface AppConfig {
  adsense: {
    canvasDrawerSlot: string;
    clientId: string;
    enabled: boolean;
    h5GamesEnabled: boolean;
    rewardedAdUnit: string;
  };
  appCode: string;
  appUrl: string;
  awsS3: {
    accessKeyId: string;
    bucket: string;
    endpoint?: string;
    forcePathStyle: boolean;
    publicUrl: string;
    region: string;
    secretAccessKey: string;
  };
  db: {
    appName: string;
    centralName: string;
    host: string;
    name: string;
    password?: string;
    port: number;
    user: string;
  };
  googleOAuth: {
    callbackUrl: string;
    clientId: string;
    clientSecret: string;
  };
  googleTagId: string;
  host: string;
  moderation: {
    dailyMaxCalls: number;
    geminiApiKey: string;
    geminiModel: string;
    ipHourlyLimit: number;
    openRouterApiKey: string;
    openRouterModel: string;
    timeoutMs: number;
    userDailyLimit: number;
    userMinuteLimit: number;
  };
  nodeEnv: string;
  placeWsUrl: string;
  port: number;
  redis: {
    host: string;
    password?: string;
    port: number;
  };
  sessionCookieName: string;
  sessionSecret: string;
  smtp: {
    from: string;
    host: string;
    pass: string;
    port: number;
    user: string;
  };
  stripe: {
    publishableKey: string;
    secretKey: string;
    webhookSecret: string;
  };
  trustProxy: boolean | number;
  turnstile: {
    enabled: boolean;
    secretKey: string;
    siteKey: string;
  };
}

function parseTrustProxy(rawValue: string | undefined): boolean | number {
  const normalized = (rawValue || '').trim().toLowerCase();
  if (normalized === 'true') {
    return 1;
  }
  const numeric = Number(normalized);
  if (Number.isInteger(numeric) && numeric > 0) {
    return numeric;
  }
  return false;
}

const config: AppConfig = {
  adsense: {
    canvasDrawerSlot: (process.env.ADSENSE_CANVAS_DRAWER_SLOT || '').trim(),
    clientId: (process.env.ADSENSE_CLIENT_ID || '').trim(),
    enabled: process.env.ADS_ENABLED === 'true',
    h5GamesEnabled: process.env.ADSENSE_H5_GAMES_ENABLED === 'true',
    rewardedAdUnit: (process.env.ADSENSE_REWARDED_AD_UNIT || '').trim(),
  },
  appCode: process.env.APP_CODE || '',
  appUrl: process.env.APP_URL || '',
  awsS3: {
    accessKeyId: process.env.AWS_S3_ACCESS_KEY_ID || '',
    bucket: process.env.AWS_S3_BUCKET || '',
    endpoint: process.env.AWS_S3_ENDPOINT || undefined,
    forcePathStyle: process.env.AWS_S3_FORCE_PATH_STYLE === 'true',
    publicUrl: process.env.AWS_S3_PUBLIC_URL || '',
    region: process.env.AWS_S3_REGION || '',
    secretAccessKey: process.env.AWS_S3_SECRET_ACCESS_KEY || '',
  },
  db: {
    appName: process.env.APP_DB_NAME || process.env.SPRITEBOARD_DB_NAME || '',
    centralName: process.env.CENTRAL_DB_NAME || process.env.DB_NAME || '',
    host: process.env.DB_HOST || '',
    name: process.env.CENTRAL_DB_NAME || process.env.DB_NAME || '',
    password: process.env.DB_PASSWORD || undefined,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || '',
  },
  googleOAuth: {
    callbackUrl: process.env.GOOGLE_CALLBACK_URL || '',
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  },
  googleTagId: (process.env.GOOGLE_TAG_ID || '').trim(),
  host: process.env.HOST || '0.0.0.0',
  moderation: {
    dailyMaxCalls: Number(process.env.MODERATION_DAILY_MAX_CALLS) || 500,
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODERATION_MODEL || '',
    ipHourlyLimit: Number(process.env.MODERATION_IP_HOURLY_LIMIT) || 10,
    openRouterApiKey: process.env.OPENROUTER_API_KEY || '',
    openRouterModel: process.env.OPENROUTER_MODERATION_MODEL || '',
    timeoutMs: Number(process.env.MODERATION_TIMEOUT_MS) || 20000,
    userDailyLimit: Number(process.env.MODERATION_USER_DAILY_LIMIT) || 15,
    userMinuteLimit: Number(process.env.MODERATION_USER_MINUTE_LIMIT) || 3,
  },
  nodeEnv: process.env.NODE_ENV || 'production',
  placeWsUrl: process.env.PLACE_WS_URL || '',
  port: Number(process.env.PORT) || 3002,
  redis: {
    host: process.env.REDIS_HOST || '',
    password: process.env.REDIS_PASSWORD || undefined,
    port: Number(process.env.REDIS_PORT) || 6379,
  },
  sessionCookieName: process.env.SESSION_COOKIE_NAME || '',
  sessionSecret: process.env.SESSION_SECRET || '',
  smtp: {
    from: process.env.SMTP_FROM || '',
    host: process.env.SMTP_HOST || '',
    pass: process.env.SMTP_PASS || '',
    port: Number(process.env.SMTP_PORT) || 465,
    user: process.env.SMTP_USER || '',
  },
  stripe: {
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || '',
    secretKey: process.env.STRIPE_SECRET_KEY || '',
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
  },
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  turnstile: {
    enabled: process.env.CLOUDFLARE_TURNSTILE_ENABLED === 'true',
    secretKey: process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY || '',
    siteKey: process.env.CLOUDFLARE_TURNSTILE_SITE_KEY || '',
  },
};

export {
  config
};

export type {
  AppConfig
};
