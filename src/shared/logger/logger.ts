import pino from 'pino';
import { env } from '../../config/environment.js';

/**
 * Structured application logger.
 *
 * Rules of thumb enforced by convention across the codebase:
 *  - Never log tokens, cookies, or other secrets (see redact below).
 *  - Prefer child loggers scoped to a guildId/commandName for traceability.
 *  - Keep messages short; put structured data in the fields object.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      'token',
      'DISCORD_TOKEN',
      '*.token',
      '*.DISCORD_TOKEN',
      'req.headers.authorization',
      '*.authorization',
      '*.cookie',
      '*.cookies',
    ],
    censor: '[REDACTED]',
  },
  transport:
    env.NODE_ENV !== 'production'
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'HH:MM:ss',
            ignore: 'pid,hostname',
          },
        }
      : undefined,
});

export type Logger = typeof logger;

/** Creates a child logger scoped to a specific guild for easier tracing. */
export function guildLogger(guildId: string): Logger {
  return logger.child({ guildId }) as Logger;
}
