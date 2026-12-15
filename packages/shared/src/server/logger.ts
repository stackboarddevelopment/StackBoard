import fs from 'fs';
import path from 'path';

type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
type LogChannel = 'app' | 'database' | 'system' | 'auth' | 'error';

interface LogOptions {
  channel: LogChannel;
  level: LogLevel;
  message: string;
  metadata?: Record<string, unknown> | Error | unknown;
}

const LOG_LEVEL_WEIGHT: Record<LogLevel, number> = {
  DEBUG: 10,
  ERROR: 40,
  INFO: 20,
  WARN: 30,
};

const MAX_LOG_FILE_BYTES = 10 * 1024 * 1024;

const SENSITIVE_KEYS = [
  'password',
  'password_hash',
  'passwordhash',
  'newpassword',
  'currentpassword',
  'confirmpassword',
  'token',
  'secret',
  'secretkey',
  'clientsecret',
  'webhooksecret',
  'encryptionkey',
  'backupencryptionkey',
  'totpencryptionkey',
  'apikey',
  'authorization',
  'cookie',
  'cookies',
  'credit_card',
  'cardnumber',
  'cvv',
  'securityticket',
  'registrationticket',
  'twofactorcode',
  'backupcodes',
  'two_factor_secret',
  'qruri',
  'temptoken',
];

function getConfiguredMinLevel(): number {
  const raw = String(process.env.LOG_LEVEL || '').trim().toUpperCase();
  if (raw === 'DEBUG' || raw === 'INFO' || raw === 'WARN' || raw === 'ERROR') {
    return LOG_LEVEL_WEIGHT[raw];
  }
  return process.env.NODE_ENV === 'production' ? LOG_LEVEL_WEIGHT.INFO : LOG_LEVEL_WEIGHT.DEBUG;
}

function sanitizeLogUrl(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  return rawUrl.replace(
    /([?&])(token|tempToken|code|state|securityTicket|registrationTicket|password|key|secret)=([^&#]*)/gi,
    '$1$2=[REDACTED]'
  );
}

function sanitizeValue(key: string, value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  const lowerKey = key.toLowerCase();
  if (SENSITIVE_KEYS.some((sk) => lowerKey.includes(sk))) {
    return '[REDACTED]';
  }

  if (typeof value === 'object') {
    return sanitizeObject(value, seen);
  }

  return value;
}

function sanitizeObject(obj: unknown, seen = new WeakSet<object>()): unknown {
  if (!obj || typeof obj !== 'object') {
    return obj;
  }

  if (seen.has(obj)) {
    return '[Circular]';
  }
  seen.add(obj);

  if (obj instanceof Error) {
    const sanitizedError: Record<string, unknown> = {
      message: obj.message,
      name: obj.name,
      stack: obj.stack,
    };
    for (const [k, v] of Object.entries(obj)) {
      sanitizedError[k] = sanitizeValue(k, v, seen);
    }
    return sanitizedError;
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeObject(item, seen));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    sanitized[k] = sanitizeValue(k, v, seen);
  }
  return sanitized;
}

class LoggerService {
  private logsDir: string;
  private writeStreams: Map<string, fs.WriteStream> = new Map();
  private fileSizes: Map<string, number> = new Map();
  private isInitialized = false;

  constructor() {
    this.logsDir = path.resolve(process.cwd(), 'logs');
  }

  private shouldWriteToFiles(): boolean {
    return process.env.LOG_TO_FILES === 'true';
  }

  private ensureLogsDirectory(): void {
    if (this.isInitialized) return;
    try {
      if (!fs.existsSync(this.logsDir)) {
        fs.mkdirSync(this.logsDir, { recursive: true });
      }
      this.isInitialized = true;
    } catch (err) {
      console.error('[Logger] Failed to create logs directory:', err);
    }
  }

  private rotateIfNeeded(filename: string): void {
    const currentSize = this.fileSizes.get(filename) || 0;
    if (currentSize < MAX_LOG_FILE_BYTES) {
      return;
    }
    const stream = this.writeStreams.get(filename);
    if (stream) {
      stream.end();
      this.writeStreams.delete(filename);
    }
    try {
      const filePath = path.join(this.logsDir, filename);
      const oldPath = path.join(this.logsDir, `${filename}.old`);
      if (fs.existsSync(oldPath)) {
        fs.unlinkSync(oldPath);
      }
      if (fs.existsSync(filePath)) {
        fs.renameSync(filePath, oldPath);
      }
    } catch {}
    this.fileSizes.set(filename, 0);
  }

  private getWriteStream(filename: string): fs.WriteStream | null {
    if (!this.shouldWriteToFiles()) {
      return null;
    }
    this.ensureLogsDirectory();
    this.rotateIfNeeded(filename);

    const existing = this.writeStreams.get(filename);
    if (existing) {
      return existing;
    }

    try {
      const filePath = path.join(this.logsDir, filename);
      let initialSize = 0;
      if (fs.existsSync(filePath)) {
        initialSize = fs.statSync(filePath).size;
      }
      this.fileSizes.set(filename, initialSize);
      const stream = fs.createWriteStream(filePath, { encoding: 'utf-8', flags: 'a' });
      stream.on('error', (err) => {
        console.error(`[Logger] Error writing to ${filename}:`, err);
      });
      this.writeStreams.set(filename, stream);
      return stream;
    } catch (err) {
      console.error(`[Logger] Failed to initialize write stream for ${filename}:`, err);
      return null;
    }
  }

  private writeFileLine(filename: string, line: string): void {
    const stream = this.getWriteStream(filename);
    if (stream && stream.writable) {
      stream.write(line);
      this.fileSizes.set(filename, (this.fileSizes.get(filename) || 0) + Buffer.byteLength(line, 'utf-8'));
    }
  }

  private formatTimestamp(date: Date = new Date()): string {
    const pad = (n: number, z = 2) => String(n).padStart(z, '0');
    const yyyy = date.getFullYear();
    const mm = pad(date.getMonth() + 1);
    const dd = pad(date.getDate());
    const hh = pad(date.getHours());
    const min = pad(date.getMinutes());
    const ss = pad(date.getSeconds());
    const ms = pad(date.getMilliseconds(), 3);
    return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}.${ms}`;
  }

  public log(options: LogOptions): void {
    const { channel, level, message, metadata } = options;
    if (LOG_LEVEL_WEIGHT[level] < getConfiguredMinLevel()) {
      return;
    }

    const timestamp = this.formatTimestamp();
    let metaString = '';
    let sanitizedMeta: unknown;

    if (metadata !== undefined) {
      try {
        sanitizedMeta = sanitizeObject(metadata);
        if (
          sanitizedMeta &&
          typeof sanitizedMeta === 'object' &&
          'stack' in sanitizedMeta &&
          'message' in sanitizedMeta &&
          'name' in sanitizedMeta
        ) {
          const errObj = sanitizedMeta as { message: string; stack: string };
          metaString = `\n  Error: ${errObj.message}\n  Stack: ${errObj.stack}`;
        } else if (
          typeof sanitizedMeta === 'object' &&
          sanitizedMeta !== null &&
          Object.keys(sanitizedMeta as Record<string, unknown>).length > 0
        ) {
          metaString = ` | metadata: ${JSON.stringify(sanitizedMeta)}`;
        } else if (typeof sanitizedMeta !== 'object') {
          metaString = ` | details: ${String(sanitizedMeta)}`;
        }
      } catch {
        sanitizedMeta = '[Unserializable Object]';
        metaString = ' | metadata: [Unserializable Object]';
      }
    }

    if (this.shouldWriteToFiles()) {
      const logLine = `[${timestamp}] [${level}] [${channel.toUpperCase()}] ${message}${metaString}\n`;
      this.writeFileLine(`${channel}.txt`, logLine);
      if (level === 'ERROR' && channel !== 'error') {
        this.writeFileLine('error.txt', logLine);
      }
      this.writeFileLine('combined.txt', logLine);
    }

    const consoleOutput = `[${timestamp}] [${channel.toUpperCase()}] [${level}] ${message}`;
    const consoleArg = sanitizedMeta !== undefined ? sanitizedMeta : '';
    if (level === 'ERROR') {
      console.error(consoleOutput, consoleArg);
    } else if (level === 'WARN') {
      console.warn(consoleOutput, consoleArg);
    } else {
      console.log(consoleOutput, consoleArg);
    }
  }

  public async close(): Promise<void> {
    const streams = Array.from(this.writeStreams.values());
    this.writeStreams.clear();
    await Promise.allSettled(
      streams.map(
        (stream) =>
          new Promise<void>((resolve) => {
            stream.end(() => resolve());
          })
      )
    );
  }

  private createChannelLogger(channel: LogChannel) {
    return {
      debug: (message: string, metadata?: unknown) => this.log({ channel, level: 'DEBUG', message, metadata }),
      error: (message: string, metadata?: unknown) => this.log({ channel, level: 'ERROR', message, metadata }),
      info: (message: string, metadata?: unknown) => this.log({ channel, level: 'INFO', message, metadata }),
      warn: (message: string, metadata?: unknown) => this.log({ channel, level: 'WARN', message, metadata }),
    };
  }

  public readonly app = this.createChannelLogger('app');
  public readonly auth = this.createChannelLogger('auth');
  public readonly database = this.createChannelLogger('database');
  public readonly error = (message: string, metadata?: unknown) =>
    this.log({ channel: 'error', level: 'ERROR', message, metadata });
  public readonly system = this.createChannelLogger('system');
}

const logger = new LoggerService();

async function closeLogger(): Promise<void> {
  await logger.close();
}

export {
  LoggerService,
  closeLogger,
  logger,
  sanitizeLogUrl,
  sanitizeObject
};

export type {
  LogChannel,
  LogLevel
};
