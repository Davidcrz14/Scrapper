// ═══════════════════════════════════════════════════════
// Tests - Utilidades helpers
// ═══════════════════════════════════════════════════════

import { sha256, sleep, chunkText, truncate, extractDomain, sanitizeFilename } from '../src/utils/helpers';

describe('Helpers', () => {
  describe('sha256', () => {
    it('genera hash consistente', () => {
      const hash1 = sha256('hola mundo');
      const hash2 = sha256('hola mundo');
      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64);
    });

    it('genera hashes diferentes para inputs diferentes', () => {
      expect(sha256('a')).not.toBe(sha256('b'));
    });
  });

  describe('sleep', () => {
    it('espera el tiempo indicado', async () => {
      const start = Date.now();
      await sleep(100);
      const elapsed = Date.now() - start;
      expect(elapsed).toBeGreaterThanOrEqual(90);
    });
  });

  describe('chunkText', () => {
    it('no dividide texto corto', () => {
      const chunks = chunkText('texto corto', 100);
      expect(chunks).toHaveLength(1);
      expect(chunks[0]).toBe('texto corto');
    });

    it('divide texto largo respetando párrafos', () => {
      const text = 'Párrafo uno con contenido.\n\nPárrafo dos con más contenido.\n\nPárrafo tres final.';
      const chunks = chunkText(text, 40);
      expect(chunks.length).toBeGreaterThan(1);
    });

    it('fuerza corte en chunks muy grandes sin saltos', () => {
      const long = 'a'.repeat(200);
      const chunks = chunkText(long, 50);
      expect(chunks.length).toBe(4);
    });
  });

  describe('truncate', () => {
    it('no trunca texto corto', () => {
      expect(truncate('hola', 10)).toBe('hola');
    });

    it('trunca texto largo con elipsis', () => {
      const result = truncate('esto es un texto largo', 10);
      expect(result).toHaveLength(10);
      expect(result.endsWith('...')).toBe(true);
    });
  });

  describe('extractDomain', () => {
    it('extrae dominio de URL válida', () => {
      expect(extractDomain('https://www.ejemplo.com/ruta')).toBe('www.ejemplo.com');
    });

    it('devuelve input si URL inválida', () => {
      expect(extractDomain('no-es-url')).toBe('no-es-url');
    });
  });

  describe('sanitizeFilename', () => {
    it('limpia caracteres especiales', () => {
      expect(sanitizeFilename('mi archivo <test>.txt')).toBe('mi_archivo_test_.txt');
    });

    it('trunca nombres largos', () => {
      const long = 'a'.repeat(300);
      expect(sanitizeFilename(long).length).toBeLessThanOrEqual(200);
    });
  });
});
