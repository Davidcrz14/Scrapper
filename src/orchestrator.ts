// ═══════════════════════════════════════════════════════
// Orchestrator - Pipeline principal de scraping + análisis
// ═══════════════════════════════════════════════════════

import { ScraperClient, FetchResult } from './scraper/client';
import { HtmlParser } from './scraper/parser';
import { ContentAnalyzer } from './llm/analyzer';
import { CacheBackend } from './cache/base';
import { ProxyManager } from './proxy/manager';
import {
  AppConfig,
  ScrapeTarget,
  ScrapeResult,
  ScrapeMetadata,
} from './types';
import { createChildLogger } from './utils/logger';
import { now } from './utils/helpers';

const log = createChildLogger({ module: 'orchestrator' });

export interface OrchestratorDeps {
  config: AppConfig;
  cache: CacheBackend;
  proxyManager: ProxyManager;
  analyzer: ContentAnalyzer | null;
}

export class Orchestrator {
  private client: ScraperClient;
  private parser: HtmlParser;
  private analyzer: ContentAnalyzer | null;
  private cache: CacheBackend;
  private config: AppConfig;
  private proxyManager: ProxyManager;

  // Métricas
  private metrics = {
    totalProcessed: 0,
    successful: 0,
    failed: 0,
    fromCache: 0,
    totalDuration: 0,
    llmAnalyses: 0,
  };

  constructor(deps: OrchestratorDeps) {
    this.config = deps.config;
    this.cache = deps.cache;
    this.proxyManager = deps.proxyManager;
    this.analyzer = deps.analyzer;

    this.client = new ScraperClient(
      deps.config.scraper,
      deps.proxyManager,
      deps.cache,
    );

    this.parser = new HtmlParser();
  }

  /**
   * Procesar un único target: fetch → parse → analyze
   */
  async processOne(target: ScrapeTarget): Promise<ScrapeResult> {
    const startTime = now();
    log.info(`Procesando: ${target.url}`);

    const metadata: ScrapeMetadata = {
      scrapedAt: new Date().toISOString(),
      duration: 0,
      fromCache: false,
      retries: 0,
      userAgent: this.config.scraper.defaultUserAgent,
    };

    try {
      // 1. FETCH
      const fetchResult: FetchResult = await this.client.fetch(target.url, {
        headers: target.headers,
      });

      metadata.fromCache = fetchResult.fromCache;
      metadata.proxy = fetchResult.proxy ?? undefined;
      metadata.retries = fetchResult.retries;

      if (fetchResult.fromCache) {
        this.metrics.fromCache++;
      }

      // 2. PARSE
      const parsed = this.parser.parse(fetchResult.html, target.selector);

      // 3. ANALYZE (opcional: solo si hay analyzer y contenido suficiente)
      let llmAnalysis = null;

      if (this.analyzer && parsed.body.length > 50) {
        try {
          llmAnalysis = await this.analyzer.analyze(parsed, target.prompt);
          this.metrics.llmAnalyses++;
        } catch (err) {
          log.warn(`Análisis LLM falló para ${target.url}: ${err instanceof Error ? err.message : err}`);
        }
      }

      metadata.duration = now() - startTime;
      this.metrics.successful++;
      this.metrics.totalProcessed++;
      this.metrics.totalDuration += metadata.duration;

      log.info(`✓ ${target.url} | ${metadata.duration}ms | ${parsed.textLength} chars${llmAnalysis ? ' | LLM ✓' : ''}`);

      return {
        url: target.url,
        status: fetchResult.fromCache ? 'cached' : 'success',
        httpStatus: fetchResult.status,
        rawHtml: fetchResult.html,
        parsedContent: parsed,
        llmAnalysis,
        metadata,
      };

    } catch (err) {
      metadata.duration = now() - startTime;
      this.metrics.failed++;
      this.metrics.totalProcessed++;
      this.metrics.totalDuration += metadata.duration;

      const errorMsg = err instanceof Error ? err.message : String(err);
      log.error(`✗ ${target.url} | ${metadata.duration}ms | ${errorMsg}`);

      return {
        url: target.url,
        status: 'error',
        parsedContent: null,
        llmAnalysis: null,
        metadata,
        error: errorMsg,
      };
    }
  }

  /**
   * Procesar múltiples targets con control de concurrencia
   */
  async processMany(targets: ScrapeTarget[]): Promise<ScrapeResult[]> {
    const concurrency = this.config.scraper.concurrency;
    const results: ScrapeResult[] = [];

    log.info(`Iniciando batch de ${targets.length} URLs (concurrencia: ${concurrency})`);

    for (let i = 0; i < targets.length; i += concurrency) {
      const batch = targets.slice(i, i + concurrency);
      const batchNum = Math.floor(i / concurrency) + 1;
      const totalBatches = Math.ceil(targets.length / concurrency);

      log.info(`Batch ${batchNum}/${totalBatches} (${batch.length} URLs)`);

      const batchResults = await Promise.allSettled(
        batch.map(target => this.processOne(target)),
      );

      for (const result of batchResults) {
        if (result.status === 'fulfilled') {
          results.push(result.value);
        } else {
          // No debería llegar aquí porque processOne captura errores
          results.push({
            url: 'unknown',
            status: 'error',
            parsedContent: null,
            llmAnalysis: null,
            metadata: {
              scrapedAt: new Date().toISOString(),
              duration: 0,
              fromCache: false,
              retries: 0,
              userAgent: '',
            },
            error: result.reason?.message || 'Error desconocido',
          });
        }
      }
    }

    this.printSummary(results);
    return results;
  }

  /**
   * Imprimir resumen de resultados
   */
  private printSummary(results: ScrapeResult[]): void {
    const successful = results.filter(r => r.status === 'success' || r.status === 'cached');
    const failed = results.filter(r => r.status === 'error');
    const cached = results.filter(r => r.status === 'cached');
    const withLLM = results.filter(r => r.llmAnalysis !== null);

    log.info('═══════════════════════════════════════');
    log.info(`RESUMEN: ${results.length} URLs procesadas`);
    log.info(`  ✓ Exitosas: ${successful.length}`);
    log.info(`  ✗ Fallidas: ${failed.length}`);
    log.info(`  ⚡ Desde caché: ${cached.length}`);
    log.info(`  🤖 Con análisis LLM: ${withLLM.length}`);
    log.info(`  ⏱ Duración total: ${this.metrics.totalDuration}ms`);
    log.info('═══════════════════════════════════════');
  }

  /**
   * Obtener métricas del orchestrator
   */
  getMetrics() {
    return {
      ...this.metrics,
      avgDuration: this.metrics.totalProcessed > 0
        ? Math.round(this.metrics.totalDuration / this.metrics.totalProcessed)
        : 0,
      proxyStats: this.proxyManager.getStats(),
    };
  }

  /**
   * Limpiar recursos
   */
  async shutdown(): Promise<void> {
    this.proxyManager.stopHealthChecks();
    await this.cache.close();
    log.info('Orchestrator cerrado correctamente');
  }
}
