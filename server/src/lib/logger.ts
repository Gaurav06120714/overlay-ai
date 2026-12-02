import pino from 'pino';
import pretty from 'pino-pretty';
import { env, isDev } from '../config/env';

// Redaction — never let credentials or platform tokens reach the logs.
// Covers request/response headers (auth + cookies) and common secret field names
// wherever they appear in a logged object.
export const redactOptions = {
  paths: [
    'req.headers.authorization',
    'req.headers.cookie',
    'res.headers["set-cookie"]',
    'password',
    'token',
    'accessToken',
    'refreshToken',
    'sessionToken',
    'tokenCipher',
    'tokenIv',
    '*.password',
    '*.token',
    '*.accessToken',
    '*.refreshToken',
    '*.sessionToken',
    '*.tokenCipher',
  ],
  censor: '[REDACTED]',
};

// In-process pretty stream (NOT pino's `transport` — that spawns a worker thread
// which dead-locks under tsx, hanging the whole service at boot).
const logger = isDev
  ? pino({ level: env.LOG_LEVEL, redact: redactOptions }, pretty({ colorize: true }))
  : pino({ level: env.LOG_LEVEL, redact: redactOptions });

export default logger;
