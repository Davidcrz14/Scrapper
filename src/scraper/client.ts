// ═══════════════════════════════════════════════════════
// Scraper Client - Cliente HTTP con proxies y reintentos
// ═══════════════════════════════════════════════════════

import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import UserAgent from 'user-agents';
import { ProxyManager } from '../proxy/manager';
import { CacheBackend } from '../cache/base';
import { ScraperConfig, ProxyEntry } from '../types';
import { sha256, retry } from '../utils/helpers';
import { createChildLogger } from '../utils/logger';

const log = createChildLogger({ module: 'scraper-client' });

export interface FetchResult {
  html: string;
  status: number;
  headers: Record<string, string>;
  url: string;
  proxy: string | null;
  latency: number;
  fromCache: boolean;
  retries: number;
}

export class ScraperClient {
  private config: ScraperConfig;
  private proxyManager: ProxyManager | null;
  private cache: CacheBackend | null;
  private client: AxiosInstance;
  private userAgent: UserAgent;

  constructor(
    config: ScraperConfig,
    proxyManager: ProxyManager | null = null,
    cache: CacheBackend | null = null,
  ) {
    this.config = config;
    this.proxyManager = proxyManager;
    this.cache = cache;
    this.userAgent = new UserAgent({ deviceCategory: 'desktop' });

    this.client = axios.create({
      timeout: config.timeout,
      maxRedirects: 10,
      decompress: true,
      validateStatus: (status) => status < 500, // aceptar 2xx, 3xx, 4xx
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,es;q=0.8',
        'Accept-Encoding': 'gzip, deflate',
        'Connection': 'keep-alive',
        'Cache-Control': 'max-age=0',
        'Referer': 'https://www.google.com/',
        'Sec-Ch-Ua': '"Chromium";v="131", "Not_A Brand";v="24"',
        'Sec-Ch-Ua-Mobile': '?0',
        'Sec-Ch-Ua-Platform': '"Linux"',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'cross-site',
        'Sec-Fetch-User': '?1',
        'Upgrade-Insecure-Requests': '1',
      },
    });
  }

  /**
   * Fetch de una URL con proxy, caché y reintentos
   */
  async fetch(
    url: string,
    options: {
      headers?: Record<string, string>;
      cacheTtl?: number;
      forceRefresh?: boolean;
    } = {},
  ): Promise<FetchResult> {
    const cacheKey = sha256(`fetch:${url}`);

    // Comprobar caché primero
    if (this.cache && !options.forceRefresh) {
      const cached = await this.cache.get<FetchResult>(cacheKey);
      if (cached) {
        log.debug(`Cache HIT para ${url}`);
        return { ...cached.value, fromCache: true };
      }
    }

    let retriesUsed = 0;
    let usedProxy: string | null = null;

    const result = await retry(
      async () => {
        const ua = this.userAgent.random().toString();
        const proxy = this.proxyManager?.getNext() ?? null;
        usedProxy = proxy?.url ?? null;

        const axiosConfig: AxiosRequestConfig = {
          url,
          method: 'GET',
          headers: {
            'User-Agent': ua,
            ...options.headers,
          },
        };

        // Configurar proxy si disponible
        if (proxy && this.proxyManager) {
          const agent = this.proxyManager.createAgent(proxy);
          axiosConfig.httpAgent = agent;
          axiosConfig.httpsAgent = agent;
        }

        const startTime = Date.now();

        try {
          const response: AxiosResponse = await this.client.request(axiosConfig);
          const latency = Date.now() - startTime;

          if (proxy) {
            this.proxyManager?.reportResult(proxy.url, true, latency);
          }

          if (response.status >= 400) {
            // Aceptar 403 si tiene contenido HTML sustancial (ej: Medium, blogs con anti-bot)
            const html = typeof response.data === 'string' ? response.data : '';
            const hasContent = html.length > 1000 && (html.includes('<html') || html.includes('<body') || html.includes('__APOLLO_STATE__'));

            if (!hasContent) {
              throw new Error(`HTTP ${response.status} para ${url}`);
            }

            log.warn(`HTTP ${response.status} pero se detectó contenido HTML (${html.length} chars), aceptando respuesta`);
          }

          log.info(`Fetch OK: ${url} [${response.status}] ${latency}ms${proxy ? ` via ${proxy.url}` : ' directo'}`);

          return {
            html: response.data as string,
            status: response.status,
            headers: response.headers as Record<string, string>,
            url,
            proxy: proxy?.url ?? null,
            latency,
            fromCache: false,
            retries: retriesUsed,
          };
        } catch (err) {
          if (proxy) {
            this.proxyManager?.reportResult(proxy.url, false);
          }
          retriesUsed++;
          throw err;
        }
      },
      this.config.maxRetries,
      this.config.retryDelay,
      `fetch:${url}`,
    );

    // Guardar en caché
    if (this.cache && result.status < 400) {
      const ttl = options.cacheTtl ?? 86400;
      await this.cache.set(cacheKey, result, ttl, {
        url,
        fetchedAt: new Date().toISOString(),
      });
    }

    return result;
  }

  /**
   * Fetch múltiple con control de concurrencia
   */
  async fetchMany(
    urls: string[],
    concurrency: number = this.config.concurrency,
  ): Promise<Map<string, FetchResult | Error>> {
    const results = new Map<string, FetchResult | Error>();

    // Procesar en batches
    for (let i = 0; i < urls.length; i += concurrency) {
      const batch = urls.slice(i, i + concurrency);

      const batchResults = await Promise.allSettled(
        batch.map(url => this.fetch(url)),
      );

      batchResults.forEach((result, idx) => {
        const url = batch[idx];
        if (result.status === 'fulfilled') {
          results.set(url, result.value);
        } else {
          results.set(url, result.reason instanceof Error ? result.reason : new Error(String(result.reason)));
        }
      });

      log.info(`Batch ${Math.floor(i / concurrency) + 1}: ${batch.length} URLs procesadas`);
    }

    return results;
  }
}
