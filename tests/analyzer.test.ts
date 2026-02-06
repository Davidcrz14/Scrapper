// ═══════════════════════════════════════════════════════
// Tests - LLM Analyzer (con mock)
// ═══════════════════════════════════════════════════════

import { ContentAnalyzer } from '../src/llm/analyzer';
import { LLMProvider } from '../src/llm/provider';
import { MemoryCache } from '../src/cache/base';
import { LLMRequest, LLMResponse, LLMConfigBlock, ParsedContent } from '../src/types';

// ── Mock Provider ────────────────────────────────────

class MockLLMProvider extends LLMProvider {
  readonly name = 'MockLLM';
  public lastRequest: LLMRequest | null = null;
  public shouldFail = false;

  async chat(request: LLMRequest): Promise<LLMResponse> {
    this.lastRequest = request;

    if (this.shouldFail) {
      throw new Error('Mock LLM error');
    }

    return {
      content: JSON.stringify({
        summary: 'Este es un resumen de prueba del contenido analizado.',
        sentiment: 'positivo',
        keywords: ['test', 'programación', 'web'],
        entities: [
          { text: 'España', type: 'location' },
          { text: 'Google', type: 'organization' },
        ],
        categories: ['tecnología'],
        language: 'es',
        customData: {},
      }),
      model: 'mock-model',
      tokensUsed: { prompt: 100, completion: 50, total: 150 },
      finishReason: 'stop',
      latency: 200,
      provider: 'mock',
      cached: false,
    };
  }

  async healthCheck(): Promise<boolean> {
    return !this.shouldFail;
  }
}

// ── Config de test ───────────────────────────────────

const TEST_LLM_CONFIG: LLMConfigBlock = {
  defaultProvider: 'mock',
  temperature: 0.5,
  maxTokens: 1000,
  rateLimit: 100, // alto para tests
  retryOnFail: true,
  fallbackToRegex: true,
  providers: {
    mock: { name: 'Mock', baseUrl: 'http://mock', model: 'mock-1' },
  },
};

function makeParsedContent(body: string): ParsedContent {
  return {
    title: 'Página de prueba',
    body,
    links: ['https://enlace.com'],
    images: ['https://img.com/foto.jpg'],
    headings: ['Título', 'Subtítulo'],
    meta: { description: 'Test' },
    textLength: body.length,
    chunks: [body],
  };
}

// ── Tests ────────────────────────────────────────────

describe('ContentAnalyzer', () => {
  let provider: MockLLMProvider;
  let cache: MemoryCache;
  let analyzer: ContentAnalyzer;

  beforeEach(() => {
    provider = new MockLLMProvider();
    cache = new MemoryCache(100);
    analyzer = new ContentAnalyzer(provider, TEST_LLM_CONFIG, cache);
  });

  afterEach(async () => {
    await cache.close();
  });

  it('analiza contenido y devuelve resultado estructurado', async () => {
    const content = makeParsedContent(
      'Este es un artículo sobre tecnología y programación web en España. Google ha lanzado un nuevo producto.');

    const result = await analyzer.analyze(content);

    expect(result.summary).toContain('resumen');
    expect(result.sentiment).toBe('positivo');
    expect(result.keywords).toContain('test');
    expect(result.entities).toHaveLength(2);
    expect(result.entities[0].text).toBe('España');
    expect(result.language).toBe('es');
    expect(result.confidence).toBeGreaterThan(0.5);
    expect(result.provider).toBe('mock');
    expect(result.tokensUsed).toBe(150);
  });

  it('usa fallback regex para contenido muy corto', async () => {
    const content = makeParsedContent('Hola');

    const result = await analyzer.analyze(content);

    expect(result.provider).toBe('regex-fallback');
    expect(result.confidence).toBeLessThan(0.5);
    expect(result.tokensUsed).toBe(0);
  });

  it('fallback a regex cuando LLM falla', async () => {
    provider.shouldFail = true;

    const content = makeParsedContent(
      'Este es contenido suficiente para intentar el análisis pero el LLM va a fallar y debería usar regex fallback.');

    const result = await analyzer.analyze(content);

    expect(result.provider).toBe('regex-fallback');
    expect(result.confidence).toBe(0.3);
  });

  it('cachea resultados de análisis', async () => {
    const content = makeParsedContent(
      'Contenido que se va a analizar dos veces para verificar la caché del analyzer.');

    // Primera vez: desde LLM
    const result1 = await analyzer.analyze(content);
    expect(result1.provider).toBe('mock');

    // Segunda vez: desde caché
    const result2 = await analyzer.analyze(content);
    expect(result2.provider).toBe('mock'); // mismo resultado cacheado
  });

  it('envía prompt personalizado', async () => {
    const content = makeParsedContent(
      'Contenido para análisis con prompt personalizado de e-commerce.');

    const customPrompt = 'Analiza este producto de e-commerce. Responde en JSON.';
    await analyzer.analyze(content, customPrompt);

    expect(provider.lastRequest).not.toBeNull();
    expect(provider.lastRequest!.messages[0].content).toBe(customPrompt);
  });

  it('customAnalysis envía texto libre', async () => {
    const response = await analyzer.customAnalysis(
      'Texto libre para análisis',
      'Eres un analizador de sentimientos.',
    );

    expect(typeof response).toBe('string');
    expect(provider.lastRequest!.messages[0].content).toBe('Eres un analizador de sentimientos.');
    expect(provider.lastRequest!.messages[1].content).toBe('Texto libre para análisis');
  });

  it('getMetrics reporta uso', async () => {
    const content = makeParsedContent(
      'Contenido para contar métricas del analyzer correctamente.');

    await analyzer.analyze(content);
    const metrics = analyzer.getMetrics();

    expect(metrics.requestCount).toBe(1);
    expect(metrics.provider).toBe('MockLLM');
  });
});
