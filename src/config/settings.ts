// ═══════════════════════════════════════════════════════
// Configuración - Carga y validación centralizada
// ═══════════════════════════════════════════════════════

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';
import * as dotenv from 'dotenv';
import { AppConfig } from '../types';

// Cargar .env
dotenv.config();

const ROOT = process.cwd();

/**
 * Lee config.yaml y resuelve variables ${ENV_VAR}
 */
function loadYamlConfig(filePath: string): Record<string, any> {
  const fullPath = path.resolve(ROOT, filePath);

  if (!fs.existsSync(fullPath)) {
    console.warn(`[config] config.yaml no encontrado en ${fullPath}, usando defaults`);
    return {};
  }

  let raw = fs.readFileSync(fullPath, 'utf-8');

  // Resolver variables de entorno: ${VAR_NAME}
  raw = raw.replace(/\$\{(\w+)\}/g, (_match, varName) => {
    return process.env[varName] || '';
  });

  return yaml.load(raw) as Record<string, any>;
}

/**
 * Obtiene un valor desde env > yaml > defaultValue
 */
function envOr<T>(envKey: string, yamlValue: T | undefined, defaultValue: T): T {
  const envVal = process.env[envKey];
  if (envVal !== undefined) {
    // Intentar parsear al tipo correcto
    if (typeof defaultValue === 'number') return Number(envVal) as T;
    if (typeof defaultValue === 'boolean') return (envVal.toLowerCase() === 'true') as unknown as T;
    return envVal as unknown as T;
  }
  return yamlValue !== undefined ? yamlValue : defaultValue;
}

/**
 * Construir la configuración completa del sistema
 */
export function loadConfig(configPath = 'config.yaml'): AppConfig {
  const yml = loadYamlConfig(configPath);

  const config: AppConfig = {
    scraper: {
      concurrency: envOr('SCRAPER_CONCURRENCY', yml.scraper?.concurrency, 5),
      timeout: envOr('SCRAPER_TIMEOUT', yml.scraper?.timeout, 30000),
      maxRetries: envOr('SCRAPER_MAX_RETRIES', yml.scraper?.maxRetries, 3),
      retryDelay: envOr('SCRAPER_RETRY_DELAY', yml.scraper?.retryDelay, 1000),
      respectRobotsTxt: yml.scraper?.respectRobotsTxt ?? true,
      defaultUserAgent: yml.scraper?.defaultUserAgent || 'SmartScraper/1.0',
    },

    proxy: {
      strategy: envOr('PROXY_STRATEGY', yml.proxy?.strategy, 'round-robin') as AppConfig['proxy']['strategy'],
      validateOnStart: envOr('PROXY_VALIDATE_ON_START', yml.proxy?.validateOnStart, true),
      healthCheckInterval: envOr('PROXY_HEALTH_CHECK_INTERVAL', yml.proxy?.healthCheckInterval, 300),
      blacklistDuration: yml.proxy?.blacklistDuration ?? 600,
      minPoolSize: yml.proxy?.minPoolSize ?? 2,
      protocols: yml.proxy?.protocols ?? ['http', 'https', 'socks5'],
    },

    cache: {
      backend: envOr('CACHE_BACKEND', yml.cache?.backend, 'disk') as AppConfig['cache']['backend'],
      ttl: envOr('CACHE_TTL', yml.cache?.ttl, 86400),
      maxSize: yml.cache?.maxSize ?? 1000,
      dir: envOr('CACHE_DIR', yml.cache?.dir, '.cache'),
      dbPath: envOr('CACHE_DB_PATH', yml.cache?.dbPath, '.cache/scraper.db'),
    },

    llm: {
      defaultProvider: yml.llm?.defaultProvider ?? 'z-ai',
      temperature: yml.llm?.temperature ?? 0.7,
      maxTokens: yml.llm?.maxTokens ?? 4096,
      rateLimit: yml.llm?.rateLimit ?? 10,
      retryOnFail: yml.llm?.retryOnFail ?? true,
      fallbackToRegex: yml.llm?.fallbackToRegex ?? true,
      providers: {
        'z-ai': {
          name: 'Z.AI',
          baseUrl: process.env.Z_AI_BASE_URL || yml.llm?.providers?.['z-ai']?.baseUrl || 'https://api.z.ai/v1',
          model: process.env.Z_AI_MODEL || yml.llm?.providers?.['z-ai']?.model || 'z-ai-default',
        },
        'openai': {
          name: 'OpenAI',
          baseUrl: process.env.OPENAI_BASE_URL || yml.llm?.providers?.openai?.baseUrl || 'https://api.openai.com/v1',
          model: process.env.OPENAI_MODEL || yml.llm?.providers?.openai?.model || 'gpt-4o-mini',
        },
      },
    },

    storage: {
      defaultFormat: yml.storage?.defaultFormat ?? 'json',
      outputDir: yml.storage?.outputDir ?? 'output',
      formats: yml.storage?.formats ?? ['json', 'csv'],
    },

    logging: {
      level: envOr('LOG_LEVEL', yml.logging?.level, 'info'),
      dir: envOr('LOG_DIR', yml.logging?.dir, 'logs'),
      maxFiles: yml.logging?.maxFiles ?? 10,
      maxSize: yml.logging?.maxSize ?? '10m',
    },
  };

  validateConfig(config);
  return config;
}

/**
 * Validaciones mínimas de cordura
 */
function validateConfig(config: AppConfig): void {
  if (config.scraper.concurrency < 1 || config.scraper.concurrency > 100) {
    throw new Error(`[config] concurrency debe estar entre 1 y 100, recibido: ${config.scraper.concurrency}`);
  }
  if (config.scraper.timeout < 1000) {
    throw new Error(`[config] timeout debe ser >= 1000ms, recibido: ${config.scraper.timeout}`);
  }
  if (config.cache.ttl < 0) {
    throw new Error(`[config] cache.ttl no puede ser negativo`);
  }
  if (!config.llm.providers[config.llm.defaultProvider]) {
    throw new Error(`[config] provider LLM "${config.llm.defaultProvider}" no configurado`);
  }
}

/**
 * Obtener API key para un provider LLM
 */
export function getLLMApiKey(provider: string): string {
  const envMap: Record<string, string> = {
    'z-ai': 'Z_AI_API_KEY',
    'openai': 'OPENAI_API_KEY',
  };

  const envKey = envMap[provider] || `${provider.toUpperCase().replace(/-/g, '_')}_API_KEY`;
  const key = process.env[envKey];

  if (!key) {
    throw new Error(`[config] API key no encontrada para "${provider}". Configura ${envKey} en .env`);
  }

  return key;
}

// Singleton: carga una vez
let _config: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (!_config) {
    _config = loadConfig();
  }
  return _config;
}

export function resetConfig(): void {
  _config = null;
}
