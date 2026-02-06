// ═══════════════════════════════════════════════════════
// Cache - Factory para selección de backend
// ═══════════════════════════════════════════════════════

import { CacheBackend, MemoryCache } from './base';
import { DiskCache } from './disk';
import { CacheConfigBlock } from '../types';

export { CacheBackend, MemoryCache, DiskCache };

/**
 * Crear el backend de caché según configuración
 */
export function createCache(config: CacheConfigBlock): CacheBackend {
  switch (config.backend) {
    case 'disk':
      return new DiskCache(config.dbPath);

    case 'memory':
      return new MemoryCache(config.maxSize);

    case 'redis':
      // TODO: Implementar RedisCache cuando se necesite escalar
      throw new Error('Redis cache no implementado aún. Usa "disk" o "memory".');

    default:
      throw new Error(`Backend de caché desconocido: ${config.backend}`);
  }
}
