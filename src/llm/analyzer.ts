// ═══════════════════════════════════════════════════════
// LLM - Analizador de contenido web con LLM
// ═══════════════════════════════════════════════════════

import { LLMProvider } from './provider';
import { CacheBackend } from '../cache/base';
import { LLMAnalysis, LLMConfigBlock, ParsedContent, LLMMessage, NamedEntity } from '../types';
import { sha256 } from '../utils/helpers';
import { createChildLogger } from '../utils/logger';

const log = createChildLogger({ module: 'llm-analyzer' });

// ── Prompts del sistema ──────────────────────────────

const SYSTEM_PROMPT = `Eres un analizador de contenido web experto. Tu trabajo es analizar el texto extraído de páginas web y devolver un análisis estructurado en formato JSON.

SIEMPRE responde con un JSON válido con esta estructura exacta:
{
  "summary": "Resumen conciso del contenido (2-3 oraciones)",
  "sentiment": "positivo | negativo | neutro | mixto",
  "keywords": ["palabra1", "palabra2", ...],
  "entities": [
    {"text": "nombre", "type": "person|organization|location|date|product|other"}
  ],
  "categories": ["categoría del contenido"],
  "language": "código ISO del idioma detectado",
  "customData": {}
}

Sé preciso, conciso y objetivo. Responde SOLO con JSON, sin texto adicional.`;

// ── Analyzer ─────────────────────────────────────────

export class ContentAnalyzer {
  private provider: LLMProvider;
  private cache: CacheBackend | null;
  private config: LLMConfigBlock;
  private requestCount = 0;
  private lastRequestTime = 0;

  constructor(
    provider: LLMProvider,
    config: LLMConfigBlock,
    cache: CacheBackend | null = null,
  ) {
    this.provider = provider;
    this.config = config;
    this.cache = cache;
  }

  /**
   * Analizar contenido parseado con LLM
   */
  async analyze(
    content: ParsedContent,
    customPrompt?: string,
  ): Promise<LLMAnalysis> {
    // Si el texto es muy corto, no vale la pena enviar al LLM
    if (content.body.length < 50) {
      log.warn(`Contenido muy corto (${content.body.length} chars), usando fallback regex`);
      return this.regexFallback(content);
    }

    // Check rate limit
    await this.enforceRateLimit();

    // Verificar caché de análisis
    const cacheKey = sha256(`analysis:${content.body.slice(0, 2000)}`);

    if (this.cache) {
      const cached = await this.cache.get<LLMAnalysis>(cacheKey);
      if (cached) {
        log.debug('Análisis LLM desde caché');
        return cached.value;
      }
    }

    try {
      // Preparar el contenido (usar el primer chunk si es muy largo)
      const textToAnalyze = content.chunks.length > 0
        ? content.chunks.slice(0, 3).join('\n\n---\n\n')
        : content.body;

      const messages: LLMMessage[] = [
        { role: 'system', content: customPrompt || SYSTEM_PROMPT },
        {
          role: 'user',
          content: `Analiza el siguiente contenido web:

TÍTULO: ${content.title}

CONTENIDO:
${textToAnalyze}

META: ${JSON.stringify(content.meta, null, 0).slice(0, 500)}
`,
        },
      ];

      const response = await this.provider.chat({
        messages,
        temperature: this.config.temperature,
        maxTokens: this.config.maxTokens,
      });

      this.requestCount++;

      // Parsear respuesta JSON del LLM
      const analysis = this.parseAnalysisResponse(response.content, response.provider, response.tokensUsed.total);

      // Guardar en caché
      if (this.cache) {
        await this.cache.set(cacheKey, analysis, 86400 * 7, {
          provider: response.provider,
          model: response.model,
        });
      }

      log.info(`Análisis completado: ${content.title.slice(0, 50)} | ${response.provider} | ${response.tokensUsed.total} tokens`);

      return analysis;

    } catch (err) {
      log.error(`Error en análisis LLM: ${err instanceof Error ? err.message : err}`);

      if (this.config.fallbackToRegex) {
        log.warn('Usando fallback regex para análisis');
        return this.regexFallback(content);
      }

      throw err;
    }
  }

  /**
   * Análisis con prompt personalizado (para casos específicos)
   */
  async customAnalysis(
    text: string,
    systemPrompt: string,
  ): Promise<string> {
    await this.enforceRateLimit();

    const response = await this.provider.chat({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: text },
      ],
      temperature: this.config.temperature,
      maxTokens: this.config.maxTokens,
    });

    this.requestCount++;
    return response.content;
  }

  /**
   * Parsear la respuesta JSON del LLM
   */
  private parseAnalysisResponse(
    raw: string,
    provider: string,
    tokensUsed: number,
  ): LLMAnalysis {
    try {
      // Extraer JSON de la respuesta (puede venir con markdown ```json ... ```)
      let jsonStr = raw.trim();

      const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (jsonMatch) {
        jsonStr = jsonMatch[1].trim();
      }

      const parsed = JSON.parse(jsonStr);

      return {
        summary: parsed.summary || '',
        sentiment: parsed.sentiment || 'neutro',
        keywords: Array.isArray(parsed.keywords) ? parsed.keywords : [],
        entities: Array.isArray(parsed.entities)
          ? parsed.entities.map((e: any) => ({
            text: e.text || '',
            type: e.type || 'other',
          })) as NamedEntity[]
          : [],
        categories: Array.isArray(parsed.categories) ? parsed.categories : [],
        language: parsed.language || 'unknown',
        customData: parsed.customData || {},
        confidence: 0.85,
        provider,
        tokensUsed,
      };
    } catch {
      log.warn('No se pudo parsear JSON del LLM, extrayendo texto plano');
      return {
        summary: raw.slice(0, 500),
        keywords: [],
        entities: [],
        categories: [],
        confidence: 0.3,
        provider,
        tokensUsed,
      };
    }
  }

  /**
   * Fallback: análisis básico con regex cuando el LLM falla
   */
  private regexFallback(content: ParsedContent): LLMAnalysis {
    // Extraer keywords simples: palabras más frecuentes > 4 chars
    const words = content.body
      .toLowerCase()
      .replace(/[^a-záéíóúñü\s]/gi, '')
      .split(/\s+/)
      .filter(w => w.length > 4);

    const freq = new Map<string, number>();
    for (const w of words) {
      freq.set(w, (freq.get(w) || 0) + 1);
    }

    const keywords = [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([word]) => word);

    // Detectar idioma simple
    const esPatterns = /\b(el|la|los|las|de|en|que|por|con|del|para|una|este)\b/gi;
    const enPatterns = /\b(the|is|are|was|were|have|has|been|will|with|this|that|from)\b/gi;
    const esCount = (content.body.match(esPatterns) || []).length;
    const enCount = (content.body.match(enPatterns) || []).length;
    const language = esCount > enCount ? 'es' : 'en';

    return {
      summary: content.body.slice(0, 300).trim() + '...',
      sentiment: 'neutro',
      keywords,
      entities: [],
      categories: [],
      language,
      confidence: 0.3, // baja confianza para regex
      provider: 'regex-fallback',
      tokensUsed: 0,
    };
  }

  /**
   * Rate limiting simple
   */
  private async enforceRateLimit(): Promise<void> {
    const minInterval = (60 / this.config.rateLimit) * 1000; // ms entre requests
    const timeSinceLastReq = Date.now() - this.lastRequestTime;

    if (timeSinceLastReq < minInterval) {
      const waitTime = minInterval - timeSinceLastReq;
      log.debug(`Rate limit: esperando ${Math.round(waitTime)}ms`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }

    this.lastRequestTime = Date.now();
  }

  /**
   * Obtener métricas
   */
  getMetrics(): { requestCount: number; provider: string } {
    return {
      requestCount: this.requestCount,
      provider: this.provider.name,
    };
  }
}
