// ═══════════════════════════════════════════════════════
// Cache - Interfaz base y backend en memoria
// ═══════════════════════════════════════════════════════

import { CacheEntry, CacheStats } from '../types';
import { now } from '../utils/helpers';
import { createChildLogger } from '../utils/logger';

const log = createChildLogger({ module: 'cache' });

/**
 * Interfaz abstracta para backends de caché
 */
export abstract class CacheBackend {
  abstract get<T>(key: string): Promise<CacheEntry<T> | null>;
  abstract set<T>(key: string, value: T, ttl: number, metadata?: Record<string, unknown>): Promise<void>;
  abstract delete(key: string): Promise<boolean>;
  abstract has(key: string): Promise<boolean>;
  abstract clear(): Promise<void>;
  abstract stats(): Promise<CacheStats>;
  abstract close(): Promise<void>;

  /**
   * Patrón get-or-fetch: si existe en caché devuelve, si no ejecuta fn y guarda
   */
  async getOrFetch<T>(
    key: string,
    fetchFn: () => Promise<T>,
    ttl: number,
    metadata?: Record<string, unknown>,
  ): Promise<{ value: T; fromCache: boolean }> {
    const cached = await this.get<T>(key);
    if (cached && cached.expiresAt > now()) {
      log.debug(`Cache HIT: ${key.slice(0, 32)}...`);
      return { value: cached.value, fromCache: true };
    }

    log.debug(`Cache MISS: ${key.slice(0, 32)}...`);
    const value = await fetchFn();
    await this.set(key, value, ttl, metadata);
    return { value, fromCache: false };
  }
}

// ── MemoryCache ──────────────────────────────────────

export class MemoryCache extends CacheBackend {
  private store = new Map<string, CacheEntry<unknown>>();
  private maxSize: number;
  private hitCount = 0;
  private missCount = 0;

  constructor(maxSize = 1000) {
    super();
    this.maxSize = maxSize;
  }

  async get<T>(key: string): Promise<CacheEntry<T> | null> {
    const entry = this.store.get(key) as CacheEntry<T> | undefined;
    if (!entry) {
      this.missCount++;
      return null;
    }

    // Expirado?
    if (entry.expiresAt < now()) {
      this.store.delete(key);
      this.missCount++;
      return null;
    }

    entry.hits++;
    this.hitCount++;
    return entry;
  }

  async set<T>(key: string, value: T, ttl: number, metadata?: Record<string, unknown>): Promise<void> {
    // Evicción LRU simple si se pasa del tamaño
    if (this.store.size >= this.maxSize) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) this.store.delete(oldestKey);
    }

    this.store.set(key, {
      key,
      value,
      createdAt: now(),
      expiresAt: now() + ttl * 1000,
      hits: 0,
      metadata,
    });
  }

  async delete(key: string): Promise<boolean> {
    return this.store.delete(key);
  }

  async has(key: string): Promise<boolean> {
    const entry = this.store.get(key);
    if (!entry) return false;
    if (entry.expiresAt < now()) {
      this.store.delete(key);
      return false;
    }
    return true;
  }

  async clear(): Promise<void> {
    this.store.clear();
    this.hitCount = 0;
    this.missCount = 0;
  }

  async stats(): Promise<CacheStats> {
    const entries = Array.from(this.store.values());
    const total = this.hitCount + this.missCount;
    return {
      totalEntries: this.store.size,
      hitCount: this.hitCount,
      missCount: this.missCount,
      hitRate: total > 0 ? (this.hitCount / total) * 100 : 0,
      oldestEntry: entries.length > 0 ? Math.min(...entries.map(e => e.createdAt)) : 0,
      newestEntry: entries.length > 0 ? Math.max(...entries.map(e => e.createdAt)) : 0,
    };
  }

  async close(): Promise<void> {
    this.store.clear();
  }
}
