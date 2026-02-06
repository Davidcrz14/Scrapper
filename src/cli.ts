#!/usr/bin/env node

// ═══════════════════════════════════════════════════════
// CLI - Interfaz de línea de comandos
// ═══════════════════════════════════════════════════════

import { Command } from 'commander';
import chalk from 'chalk';
import * as fs from 'fs';
import * as path from 'path';
import { loadConfig, getLLMApiKey } from './config/settings';
import { ProxyManager } from './proxy/manager';
import { createCache } from './cache/index';
import { createLLMProvider, ContentAnalyzer } from './llm/index';
import { Orchestrator } from './orchestrator';
import { exportResults } from './storage/exporter';
import { ScrapeTarget, OutputFormat } from './types';
import { getLogger } from './utils/logger';

const VERSION = '1.0.0';

const program = new Command();

program
  .name('scraper')
  .description(chalk.cyan('🕷  Smart Scraper — Scraper inteligente con proxies, caché y LLM'))
  .version(VERSION);

// ── Comando: scrape ──────────────────────────────────

program
  .command('scrape')
  .description('Scrapear una o más URLs')
  .argument('[urls...]', 'URLs a scrapear')
  .option('-f, --file <path>', 'Archivo con URLs (una por línea o JSON)')
  .option('-s, --selector <css>', 'Selector CSS para contenido principal')
  .option('-p, --provider <name>', 'Proveedor LLM (z-ai, openai)', 'z-ai')
  .option('--no-llm', 'Deshabilitar análisis LLM')
  .option('--no-proxy', 'Deshabilitar proxies')
  .option('--no-cache', 'Deshabilitar caché')
  .option('-o, --output <format>', 'Formato de salida (json, csv)', 'json')
  .option('--output-dir <dir>', 'Directorio de salida', 'output')
  .option('--concurrency <n>', 'Concurrencia máxima', '5')
  .option('--timeout <ms>', 'Timeout por request en ms', '30000')
  .option('--prompt <text>', 'Prompt personalizado para análisis LLM')
  .option('--pretty', 'JSON formateado', true)
  .option('--include-html', 'Incluir HTML crudo en salida', false)
  .action(async (urls: string[], opts) => {
    try {
      const config = loadConfig();
      const log = getLogger();

      // Override config con opciones CLI
      config.scraper.concurrency = parseInt(opts.concurrency);
      config.scraper.timeout = parseInt(opts.timeout);

      console.log(chalk.cyan('\n🕷  Smart Scraper v' + VERSION));
      console.log(chalk.gray('═'.repeat(50)));

      // Resolver URLs
      const targets = resolveTargets(urls, opts);

      if (targets.length === 0) {
        console.log(chalk.red('✗ No se proporcionaron URLs'));
        console.log(chalk.gray('  Uso: scraper scrape https://ejemplo.com'));
        console.log(chalk.gray('  O:   scraper scrape -f urls.txt'));
        process.exit(1);
      }

      console.log(chalk.white(`  URLs: ${targets.length}`));
      console.log(chalk.white(`  Provider LLM: ${opts.llm !== false ? opts.provider : 'deshabilitado'}`));
      console.log(chalk.white(`  Proxy: ${opts.proxy !== false ? 'activo' : 'deshabilitado'}`));
      console.log(chalk.white(`  Caché: ${opts.cache !== false ? 'activo' : 'deshabilitado'}`));
      console.log(chalk.white(`  Concurrencia: ${config.scraper.concurrency}`));
      console.log(chalk.gray('─'.repeat(50)));

      // Inicializar componentes
      const cache = opts.cache !== false ? createCache(config.cache) : createCache({ ...config.cache, backend: 'memory' });

      const proxyManager = new ProxyManager(config.proxy);
      if (opts.proxy !== false) {
        const proxyFile = process.env.PROXY_LIST_FILE || 'proxies.json';
        await proxyManager.loadFromFile(proxyFile);
      }

      let analyzer: ContentAnalyzer | null = null;
      if (opts.llm !== false) {
        try {
          const providerConfig = config.llm.providers[opts.provider];
          if (!providerConfig) {
            console.log(chalk.yellow(`⚠ Provider "${opts.provider}" no configurado, LLM deshabilitado`));
          } else {
            const apiKey = getLLMApiKey(opts.provider);
            const llmProvider = createLLMProvider(opts.provider, providerConfig, apiKey);
            analyzer = new ContentAnalyzer(llmProvider, config.llm, cache);
          }
        } catch (err: any) {
          console.log(chalk.yellow(`⚠ LLM no disponible: ${err.message}`));
        }
      }

      // Ejecutar
      const orchestrator = new Orchestrator({
        config,
        cache,
        proxyManager,
        analyzer,
      });

      const startTime = Date.now();
      const results = await orchestrator.processMany(targets);
      const totalTime = Date.now() - startTime;

      // Exportar resultados
      const outputPath = exportResults(results, {
        format: opts.output as OutputFormat,
        outputDir: opts.outputDir,
        includeRawHtml: opts.includeHtml,
        pretty: opts.pretty,
      });

      // Resumen
      console.log(chalk.gray('\n─'.repeat(50)));
      const successful = results.filter(r => r.status !== 'error').length;
      const failed = results.filter(r => r.status === 'error').length;

      console.log(chalk.green(`  ✓ Exitosas: ${successful}`));
      if (failed > 0) console.log(chalk.red(`  ✗ Fallidas: ${failed}`));
      console.log(chalk.blue(`  ⏱ Tiempo total: ${totalTime}ms`));
      console.log(chalk.white(`  💾 Guardado en: ${outputPath}`));
      console.log(chalk.gray('═'.repeat(50) + '\n'));

      // Métricas del orchestrator
      const metrics = orchestrator.getMetrics();
      if (metrics.proxyStats.total > 0) {
        console.log(chalk.gray(`  Proxies: ${metrics.proxyStats.alive}/${metrics.proxyStats.total} activos (${metrics.proxyStats.successRate.toFixed(1)}% éxito)`));
      }

      await orchestrator.shutdown();

    } catch (err: any) {
      console.error(chalk.red(`\n✗ Error: ${err.message}`));
      process.exit(1);
    }
  });

// ── Comando: proxy-check ─────────────────────────────

program
  .command('proxy-check')
  .description('Verificar estado de proxies')
  .option('-f, --file <path>', 'Archivo de proxies', 'proxies.json')
  .action(async (opts) => {
    try {
      const config = loadConfig();
      console.log(chalk.cyan('\n🔍 Verificando proxies...\n'));

      const manager = new ProxyManager(config.proxy);
      await manager.loadFromFile(opts.file);

      if (manager.poolSize === 0) {
        console.log(chalk.yellow('No hay proxies configurados'));
        return;
      }

      await manager.healthCheckAll();
      const stats = manager.getStats();

      console.log(chalk.white(`\nResultados:`));
      console.log(chalk.green(`  ✓ Activos: ${stats.alive}`));
      console.log(chalk.red(`  ✗ Caídos: ${stats.total - stats.alive}`));
      console.log(chalk.blue(`  ⏱ Latencia promedio: ${stats.avgLatency}ms`));
      console.log(chalk.gray(`  Total: ${stats.total}\n`));

    } catch (err: any) {
      console.error(chalk.red(`✗ Error: ${err.message}`));
    }
  });

// ── Comando: cache-stats ─────────────────────────────

program
  .command('cache-stats')
  .description('Ver estadísticas de caché')
  .action(async () => {
    try {
      const config = loadConfig();
      const cache = createCache(config.cache);
      const stats = await cache.stats();

      console.log(chalk.cyan('\n📊 Estadísticas de caché:\n'));
      console.log(chalk.white(`  Entradas: ${stats.totalEntries}`));
      console.log(chalk.green(`  Hits: ${stats.hitCount}`));
      console.log(chalk.red(`  Misses: ${stats.missCount}`));
      console.log(chalk.blue(`  Hit rate: ${stats.hitRate.toFixed(1)}%`));

      if (stats.oldestEntry > 0) {
        console.log(chalk.gray(`  Más antigua: ${new Date(stats.oldestEntry).toISOString()}`));
        console.log(chalk.gray(`  Más reciente: ${new Date(stats.newestEntry).toISOString()}`));
      }
      console.log();

      await cache.close();
    } catch (err: any) {
      console.error(chalk.red(`✗ Error: ${err.message}`));
    }
  });

// ── Comando: cache-clear ─────────────────────────────

program
  .command('cache-clear')
  .description('Limpiar toda la caché')
  .action(async () => {
    try {
      const config = loadConfig();
      const cache = createCache(config.cache);
      await cache.clear();
      console.log(chalk.green('✓ Caché limpiada'));
      await cache.close();
    } catch (err: any) {
      console.error(chalk.red(`✗ Error: ${err.message}`));
    }
  });

// ── Helpers ──────────────────────────────────────────

function resolveTargets(urls: string[], opts: any): ScrapeTarget[] {
  const targets: ScrapeTarget[] = [];

  // URLs directas del CLI
  for (const url of urls) {
    targets.push({
      url,
      selector: opts.selector,
      prompt: opts.prompt,
    });
  }

  // URLs desde archivo
  if (opts.file) {
    const filePath = path.resolve(process.cwd(), opts.file);

    if (!fs.existsSync(filePath)) {
      console.log(chalk.red(`✗ Archivo no encontrado: ${filePath}`));
      return targets;
    }

    const content = fs.readFileSync(filePath, 'utf-8');

    // Intentar parsear como JSON
    try {
      const jsonTargets = JSON.parse(content);

      if (Array.isArray(jsonTargets)) {
        for (const item of jsonTargets) {
          if (typeof item === 'string') {
            targets.push({ url: item, selector: opts.selector, prompt: opts.prompt });
          } else if (item.url) {
            targets.push({
              url: item.url,
              selector: item.selector || opts.selector,
              prompt: item.prompt || opts.prompt,
              headers: item.headers,
              tags: item.tags,
            });
          }
        }
      }
    } catch {
      // No es JSON, tratar como lista de URLs (una por línea)
      const lines = content.split('\n')
        .map(l => l.trim())
        .filter(l => l && !l.startsWith('#'));

      for (const line of lines) {
        targets.push({ url: line, selector: opts.selector, prompt: opts.prompt });
      }
    }
  }

  return targets;
}

// ── Run ──────────────────────────────────────────────

program.parse();
