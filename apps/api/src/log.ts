import pino from 'pino';
import type { Config } from './config.js';

export function logger(config: Config) {
  return pino({ level: config.LOG_LEVEL, redact: { paths: ['*.password', '*.cookie'], censor: '[redacted]' } });
}
