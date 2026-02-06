// ═══════════════════════════════════════════════════════
// Storage - Exportadores de resultados
// ═══════════════════════════════════════════════════════

import * as fs from 'fs';
import * as path from 'path';
import { ScrapeResult, ExportOptions } from '../types';
import { sanitizeFilename } from '../utils/helpers';
import { createChildLogger } from '../utils/logger';

const log = createChildLogger({ module: 'storage' });

// ── JSON Exporter ────────────────────────────────────

export function exportToJson(
  results: ScrapeResult[],
  options: ExportOptions,
): string {
  const dir = path.resolve(process.cwd(), options.outputDir);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const filename = options.filename
    ? sanitizeFilename(options.filename) + '.json'
    : `scrape_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;

  const filePath = path.join(dir, filename);

  const output = results.map(r => {
    const entry: Record<string, unknown> = {
      url: r.url,
      status: r.status,
      httpStatus: r.httpStatus,
      scrapedAt: r.metadata.scrapedAt,
      duration: r.metadata.duration,
      fromCache: r.metadata.fromCache,
      proxy: r.metadata.proxy,
    };

    if (r.parsedContent) {
      entry.title = r.parsedContent.title;
      entry.textLength = r.parsedContent.textLength;
      entry.headings = r.parsedContent.headings;
      entry.links = r.parsedContent.links.length;
      entry.images = r.parsedContent.images.length;
      entry.meta = r.parsedContent.meta;

      if (options.includeRawHtml) {
        entry.body = r.parsedContent.body;
      }
    }

    if (r.llmAnalysis) {
      entry.analysis = {
        summary: r.llmAnalysis.summary,
        sentiment: r.llmAnalysis.sentiment,
        keywords: r.llmAnalysis.keywords,
        entities: r.llmAnalysis.entities,
        categories: r.llmAnalysis.categories,
        language: r.llmAnalysis.language,
        confidence: r.llmAnalysis.confidence,
        provider: r.llmAnalysis.provider,
        tokensUsed: r.llmAnalysis.tokensUsed,
      };
    }

    if (r.error) {
      entry.error = r.error;
    }

    return entry;
  });

  const json = options.pretty
    ? JSON.stringify(output, null, 2)
    : JSON.stringify(output);

  fs.writeFileSync(filePath, json, 'utf-8');
  log.info(`Exportado JSON: ${filePath} (${results.length} resultados)`);
  return filePath;
}

// ── CSV Exporter ─────────────────────────────────────

export function exportToCsv(
  results: ScrapeResult[],
  options: ExportOptions,
): string {
  const dir = path.resolve(process.cwd(), options.outputDir);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const filename = options.filename
    ? sanitizeFilename(options.filename) + '.csv'
    : `scrape_${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;

  const filePath = path.join(dir, filename);

  const headers = [
    'url', 'status', 'httpStatus', 'title', 'textLength',
    'headings', 'links', 'images', 'summary',
    'sentiment', 'keywords', 'categories', 'language',
    'confidence', 'llmProvider', 'tokensUsed',
    'duration', 'fromCache', 'proxy', 'scrapedAt', 'error',
  ];

  const rows = results.map(r => {
    const row = [
      r.url,
      r.status,
      r.httpStatus ?? '',
      csvEscape(r.parsedContent?.title ?? ''),
      r.parsedContent?.textLength ?? '',
      r.parsedContent?.headings?.length ?? '',
      r.parsedContent?.links?.length ?? '',
      r.parsedContent?.images?.length ?? '',
      csvEscape(r.llmAnalysis?.summary ?? ''),
      r.llmAnalysis?.sentiment ?? '',
      csvEscape((r.llmAnalysis?.keywords ?? []).join('; ')),
      csvEscape((r.llmAnalysis?.categories ?? []).join('; ')),
      r.llmAnalysis?.language ?? '',
      r.llmAnalysis?.confidence ?? '',
      r.llmAnalysis?.provider ?? '',
      r.llmAnalysis?.tokensUsed ?? '',
      r.metadata.duration,
      r.metadata.fromCache,
      r.metadata.proxy ?? '',
      r.metadata.scrapedAt,
      csvEscape(r.error ?? ''),
    ];
    return row.join(',');
  });

  const csv = [headers.join(','), ...rows].join('\n');
  fs.writeFileSync(filePath, csv, 'utf-8');
  log.info(`Exportado CSV: ${filePath} (${results.length} resultados)`);
  return filePath;
}

function csvEscape(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

// ── Export dispatcher ────────────────────────────────

export function exportResults(
  results: ScrapeResult[],
  options: ExportOptions,
): string {
  switch (options.format) {
    case 'json':
      return exportToJson(results, options);
    case 'csv':
      return exportToCsv(results, options);
    default:
      throw new Error(`Formato de export no soportado: ${options.format}`);
  }
}
