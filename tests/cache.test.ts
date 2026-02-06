// ═══════════════════════════════════════════════════════
// Tests - Cache (MemoryCache)
// ═══════════════════════════════════════════════════════

import { MemoryCache } from '../src/cache/base';

describe('MemoryCache', () => {
  let cache: MemoryCache;

  beforeEach(() => {
    cache = new MemoryCache(100);
  });

  afterEach(async () => {
    await cache.close();
  });

  it('set y get básico', async () => {
    await cache.set('key1', { data: 'hola' }, 60);
    const result = await cache.get<{ data: string }>('key1');

    expect(result).not.toBeNull();
    expect(result!.value.data).toBe('hola');
    expect(result!.key).toBe('key1');
  });

  it('retorna null para key inexistente', async () => {
    const result = await cache.get('no-existe');
    expect(result).toBeNull();
  });

  it('entradas expiradas retornan null', async () => {
    await cache.set('temporal', 'valor', 0); // TTL = 0 → expira inmediatamente

    // Esperar 10ms para asegurar expiración
    await new Promise(r => setTimeout(r, 10));
    const result = await cache.get('temporal');
    expect(result).toBeNull();
  });

  it('has detecta existencia', async () => {
    await cache.set('existe', true, 60);
    expect(await cache.has('existe')).toBe(true);
    expect(await cache.has('no-existe')).toBe(false);
  });

  it('delete elimina entrada', async () => {
    await cache.set('borrar', 123, 60);
    expect(await cache.has('borrar')).toBe(true);

    await cache.delete('borrar');
    expect(await cache.has('borrar')).toBe(false);
  });

  it('clear limpia todo', async () => {
    await cache.set('a', 1, 60);
    await cache.set('b', 2, 60);
    await cache.set('c', 3, 60);

    await cache.clear();
    const stats = await cache.stats();
    expect(stats.totalEntries).toBe(0);
  });

  it('getOrFetch usa caché si existe', async () => {
    await cache.set('cached-fn', 'valor-cacheado', 60);

    let fetchCalled = false;
    const result = await cache.getOrFetch('cached-fn', async () => {
      fetchCalled = true;
      return 'nuevo-valor';
    }, 60);

    expect(result.fromCache).toBe(true);
    expect(result.value).toBe('valor-cacheado');
    expect(fetchCalled).toBe(false);
  });

  it('getOrFetch ejecuta fn si no existe en caché', async () => {
    const result = await cache.getOrFetch('nueva-key', async () => {
      return 'valor-fresco';
    }, 60);

    expect(result.fromCache).toBe(false);
    expect(result.value).toBe('valor-fresco');

    // Verificar que se guardó
    const cached = await cache.get<string>('nueva-key');
    expect(cached).not.toBeNull();
    expect(cached!.value).toBe('valor-fresco');
  });

  it('evicción cuando se excede maxSize', async () => {
    const smallCache = new MemoryCache(3);

    await smallCache.set('a', 1, 60);
    await smallCache.set('b', 2, 60);
    await smallCache.set('c', 3, 60);
    await smallCache.set('d', 4, 60); // debería evictar 'a'

    expect(await smallCache.has('a')).toBe(false);
    expect(await smallCache.has('d')).toBe(true);

    await smallCache.close();
  });

  it('stats reporta correctamente', async () => {
    await cache.set('x', 1, 60);
    await cache.set('y', 2, 60);

    await cache.get('x');  // hit
    await cache.get('x');  // hit
    await cache.get('z');  // miss

    const stats = await cache.stats();
    expect(stats.totalEntries).toBe(2);
    expect(stats.hitCount).toBe(2);
    expect(stats.missCount).toBe(1);
    expect(stats.hitRate).toBeCloseTo(66.67, 0);
  });
});
