// ═══════════════════════════════════════════════════════
// Smart Scraper - Tipos globales del sistema
// ═══════════════════════════════════════════════════════

// ── Proxy ─────────────────────────────────────────────

export type ProxyProtocol = 'http' | 'https' | 'socks5';
export type ProxyStrategy = 'round-robin' | 'random' | 'weighted';

export interface ProxyAuth {
  username: string;
  password: string;
}

export interface ProxyEntry {
  url: string;
  protocol: ProxyProtocol;
  country?: string;
  weight: number;
  auth: ProxyAuth | null;
}

export interface ProxyHealth {
  proxy: ProxyEntry;
  alive: boolean;
  latency: number;          // ms
  lastChecked: number;       // timestamp
  consecutiveFails: number;
  blacklistedUntil: number;  // timestamp, 0 = no blacklist
  totalRequests: number;
  successfulRequests: number;
}

export interface ProxyProviderConfig {
  name: string;
  enabled: boolean;
  endpoint: string;
  username: string;
  password: string;
  zone?: string;
}

export interface ProxiesFile {
  proxies: ProxyEntry[];
  providers: ProxyProviderConfig[];
}

// ── Cache ─────────────────────────────────────────────

export type CacheBackendType = 'disk' | 'memory' | 'redis';

export interface CacheEntry<T = unknown> {
  key: string;
  value: T;
  createdAt: number;
  expiresAt: number;
  hits: number;
  metadata?: Record<string, unknown>;
}

export interface CacheStats {
  totalEntries: number;
  hitCount: number;
  missCount: number;
  hitRate: number;
  oldestEntry: number;
  newestEntry: number;
}

// ── LLM ───────────────────────────────────────────────

export type LLMProviderName = 'z-ai' | 'openai' | string;

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMRequest {
  messages: LLMMessage[];
  temperature?: number;
  maxTokens?: number;
  model?: string;
}

export interface LLMResponse {
  content: string;
  model: string;
  tokensUsed: {
    prompt: number;
    completion: number;
    total: number;
  };
  finishReason: string;
  latency: number;       // ms
  provider: string;
  cached: boolean;
}

export interface LLMProviderConfig {
  name: string;
  baseUrl: string;
  model: string;
}

// ── Scraper ───────────────────────────────────────────

export interface ScrapeTarget {
  url: string;
  selector?: string;        // CSS selector para contenido principal
  waitFor?: number;          // ms de espera adicional
  headers?: Record<string, string>;
  prompt?: string;           // prompt personalizado para LLM
  tags?: string[];           // etiquetas para organización
}

export interface ScrapeResult {
  url: string;
  status: 'success' | 'error' | 'cached' | 'partial';
  httpStatus?: number;
  rawHtml?: string;
  parsedContent: ParsedContent | null;
  llmAnalysis: LLMAnalysis | null;
  metadata: ScrapeMetadata;
  error?: string;
}

export interface ParsedContent {
  title: string;
  body: string;
  links: string[];
  images: string[];
  headings: string[];
  meta: Record<string, string>;
  textLength: number;
  chunks: string[];          // texto dividido para LLM
}

export interface LLMAnalysis {
  summary: string;
  sentiment?: string;
  keywords: string[];
  entities: NamedEntity[];
  categories: string[];
  language?: string;
  customData?: Record<string, unknown>;
  confidence: number;
  provider: string;
  tokensUsed: number;
}

export interface NamedEntity {
  text: string;
  type: 'person' | 'organization' | 'location' | 'date' | 'product' | 'other';
}

export interface ScrapeMetadata {
  scrapedAt: string;         // ISO timestamp
  duration: number;          // ms total
  proxy?: string;
  fromCache: boolean;
  retries: number;
  userAgent: string;
}

// ── Storage ───────────────────────────────────────────

export type OutputFormat = 'json' | 'csv';

export interface ExportOptions {
  format: OutputFormat;
  outputDir: string;
  filename?: string;
  includeRawHtml: boolean;
  pretty: boolean;
}

// ── Config ────────────────────────────────────────────

export interface AppConfig {
  scraper: ScraperConfig;
  proxy: ProxyConfigBlock;
  cache: CacheConfigBlock;
  llm: LLMConfigBlock;
  storage: StorageConfig;
  logging: LoggingConfig;
}

export interface ScraperConfig {
  concurrency: number;
  timeout: number;
  maxRetries: number;
  retryDelay: number;
  respectRobotsTxt: boolean;
  defaultUserAgent: string;
}

export interface ProxyConfigBlock {
  strategy: ProxyStrategy;
  validateOnStart: boolean;
  healthCheckInterval: number;
  blacklistDuration: number;
  minPoolSize: number;
  protocols: ProxyProtocol[];
}

export interface CacheConfigBlock {
  backend: CacheBackendType;
  ttl: number;
  maxSize: number;
  dir: string;
  dbPath: string;
}

export interface LLMConfigBlock {
  defaultProvider: LLMProviderName;
  temperature: number;
  maxTokens: number;
  rateLimit: number;
  retryOnFail: boolean;
  fallbackToRegex: boolean;
  providers: Record<string, LLMProviderConfig>;
}

export interface StorageConfig {
  defaultFormat: OutputFormat;
  outputDir: string;
  formats: OutputFormat[];
}

export interface LoggingConfig {
  level: string;
  dir: string;
  maxFiles: number;
  maxSize: string;
}
