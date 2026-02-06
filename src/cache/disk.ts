// ═══════════════════════════════════════════════════════
// Cache - Backend SQLite en disco
// ═══════════════════════════════════════════════════════

import * as fs from 'fs';
import * as path from 'path';
import Database from 'better-sqlite3';
import { CacheBackend } from './base';
import { CacheEntry, CacheStats } from '../types';
import { now } from '../utils/helpers';
import { createChildLogger } from '../utils/logger';

const log = createChildLogger({ module: 'disk-cache' });

export class DiskCache extends CacheBackend {
  private db: Database.Database;
  private hitCount = 0;
  private missCount = 0;

  constructor(dbPath: string) {
    super();

    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS cache (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        hits INTEGER DEFAULT 0,
        metadata TEXT
      )
    `);

    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_cache_expires ON cache(expires_at)
    `);

    log.info(`DiskCache inicializado en ${dbPath}`);

    // Limpiar entradas expiradas al iniciar
    this.cleanup();
  }

  async get<T>(key: string): Promise<CacheEntry<T> | null> {
    const row = this.db.prepare('SELECT * FROM cache WHERE key = ?').get(key) as any;

    if (!row) {
      this.missCount++;
      return null;
    }

    if (row.expires_at < now()) {
      this.db.prepare('DELETE FROM cache WHERE key = ?').run(key);
      this.missCount++;
      return null;
    }

    // Incrementar hits
    this.db.prepare('UPDATE cache SET hits = hits + 1 WHERE key = ?').run(key);
    this.hitCount++;

    return {
      key: row.key,
      value: JSON.parse(row.value) as T,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      hits: row.hits + 1,
      metadata: row.metadata ? JSON.parse(row.metadata) : undefined,
    };
  }

  async set<T>(key: string, value: T, ttl: number, metadata?: Record<string, unknown>): Promise<void> {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO cache (key, value, created_at, expires_at, hits, metadata)
      VALUES (?, ?, ?, ?, 0, ?)
    `);

    stmt.run(
      key,
      JSON.stringify(value),
      now(),
      now() + ttl * 1000,
      metadata ? JSON.stringify(metadata) : null,
    );
  }

  async delete(key: string): Promise<boolean> {
    const result = this.db.prepare('DELETE FROM cache WHERE key = ?').run(key);
    return result.changes > 0;
  }

  async has(key: string): Promise<boolean> {
    const row = this.db.prepare(
      'SELECT 1 FROM cache WHERE key = ? AND expires_at > ?'
    ).get(key, now()) as any;
    return !!row;
  }

  async clear(): Promise<void> {
    this.db.prepare('DELETE FROM cache').run();
    this.hitCount = 0;
    this.missCount = 0;
  }

  async stats(): Promise<CacheStats> {
    const count = (this.db.prepare('SELECT COUNT(*) as c FROM cache WHERE expires_at > ?').get(now()) as any)?.c ?? 0;
    const oldest = (this.db.prepare('SELECT MIN(created_at) as v FROM cache').get() as any)?.v ?? 0;
    const newest = (this.db.prepare('SELECT MAX(created_at) as v FROM cache').get() as any)?.v ?? 0;

    const total = this.hitCount + this.missCount;

    return {
      totalEntries: count,
      hitCount: this.hitCount,
      missCount: this.missCount,
      hitRate: total > 0 ? (this.hitCount / total) * 100 : 0,
      oldestEntry: oldest,
      newestEntry: newest,
    };
  }

  async close(): Promise<void> {
    this.db.close();
  }

  /**
   * Eliminar entradas expiradas
   */
  private cleanup(): void {
    const result = this.db.prepare('DELETE FROM cache WHERE expires_at < ?').run(now());
    if (result.changes > 0) {
      log.info(`Limpieza de caché: ${result.changes} entradas expiradas eliminadas`);
    }
  }
}
