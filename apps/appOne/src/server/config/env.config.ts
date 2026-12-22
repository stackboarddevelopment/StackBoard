import { parseDbPoolLimit } from '@boardstack/shared/server';

interface AppConfig {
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
    poolLimit: number;
    port: number;
    user: string;
  };
  frankfurterUrl: string;
  googleOAuth: {
    callbackUrl: string;
    clientId: string;
    clientSecret: string;
  };
  host: string;
  logLevel: string;
  logToFiles: boolean;
  nodeEnv: string;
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
  totpEncryptionKey: string;
  trustCloudflare: boolean;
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
    appName: process.env.APP_DB_NAME || process.env.APP_ONE_DB_NAME || '',
    centralName: process.env.CENTRAL_DB_NAME || process.env.DB_NAME || '',
    host: process.env.DB_HOST || '',
    name: process.env.CENTRAL_DB_NAME || process.env.DB_NAME || '',
    password: process.env.DB_PASSWORD || undefined,
    poolLimit: parseDbPoolLimit(process.env.DB_POOL_LIMIT, 20),
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || '',
  },
  frankfurterUrl: process.env.FRANKFURTER_URL || '',
  googleOAuth: {
    callbackUrl: process.env.GOOGLE_CALLBACK_URL || '',
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  },
  host: process.env.HOST || '0.0.0.0',
  logLevel: process.env.LOG_LEVEL || 'info',
  logToFiles: process.env.LOG_TO_FILES === 'true',
  nodeEnv: process.env.NODE_ENV || 'production',
  port: Number(process.env.PORT) || 3001,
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
  totpEncryptionKey: process.env.TOTP_ENCRYPTION_KEY || '',
  trustCloudflare: process.env.TRUST_CLOUDFLARE === 'true',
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
