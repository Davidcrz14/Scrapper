// ═══════════════════════════════════════════════════════
// Logger - Sistema de logging estructurado con Winston
// ═══════════════════════════════════════════════════════

import * as winston from 'winston';
import * as path from 'path';
import * as fs from 'fs';
import { getConfig } from '../config/settings';

let _logger: winston.Logger | null = null;

export function getLogger(): winston.Logger {
  if (_logger) return _logger;

  const config = getConfig();
  const logDir = path.resolve(process.cwd(), config.logging.dir);

  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  _logger = winston.createLogger({
    level: config.logging.level,
    format: winston.format.combine(
      winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
      winston.format.errors({ stack: true }),
      winston.format.json(),
    ),
    defaultMeta: { service: 'smart-scraper' },
    transports: [
      // Console con colores
      new winston.transports.Console({
        format: winston.format.combine(
          winston.format.colorize(),
          winston.format.printf(({ timestamp, level, message, service, ...meta }) => {
            const metaStr = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
            return `${timestamp} [${service}] ${level}: ${message}${metaStr}`;
          }),
        ),
      }),
      // Archivo: todos los logs
      new winston.transports.File({
        filename: path.join(logDir, 'scraper.log'),
        maxsize: parseInt(config.logging.maxSize) * 1024 * 1024 || 10485760,
        maxFiles: config.logging.maxFiles,
      }),
      // Archivo: solo errores
      new winston.transports.File({
        filename: path.join(logDir, 'error.log'),
        level: 'error',
        maxsize: parseInt(config.logging.maxSize) * 1024 * 1024 || 10485760,
        maxFiles: config.logging.maxFiles,
      }),
    ],
  });

  return _logger;
}

/**
 * Crear un logger hijo con contexto (ej: módulo, URL)
 */
export function createChildLogger(meta: Record<string, unknown>): winston.Logger {
  return getLogger().child(meta);
}
