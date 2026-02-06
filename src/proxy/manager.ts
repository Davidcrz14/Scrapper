// ═══════════════════════════════════════════════════════
// Proxy Manager - Gestión y rotación de proxies
// ═══════════════════════════════════════════════════════

import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';
import { HttpProxyAgent } from 'http-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import {
  ProxyEntry,
  ProxyHealth,
  ProxyStrategy,
  ProxiesFile,
  ProxyConfigBlock,
} from '../types';
import { now } from '../utils/helpers';
import { createChildLogger } from '../utils/logger';

const log = createChildLogger({ module: 'proxy-manager' });

// ── Estrategias de rotación ──────────────────────────

interface RotationStrategy {
  select(pool: ProxyHealth[]): ProxyHealth | null;
}

class RoundRobinStrategy implements RotationStrategy {
  private index = 0;

  select(pool: ProxyHealth[]): ProxyHealth | null {
    const available = pool.filter(p => this.isAvailable(p));
    if (available.length === 0) return null;
    this.index = this.index % available.length;
    const selected = available[this.index];
    this.index++;
    return selected;
  }

  private isAvailable(p: ProxyHealth): boolean {
    return p.alive && p.blacklistedUntil < now();
  }
}

class RandomStrategy implements RotationStrategy {
  select(pool: ProxyHealth[]): ProxyHealth | null {
    const available = pool.filter(p => p.alive && p.blacklistedUntil < now());
    if (available.length === 0) return null;
    return available[Math.floor(Math.random() * available.length)];
  }
}

class WeightedStrategy implements RotationStrategy {
  select(pool: ProxyHealth[]): ProxyHealth | null {
    const available = pool.filter(p => p.alive && p.blacklistedUntil < now());
    if (available.length === 0) return null;

    const totalWeight = available.reduce((sum, p) => sum + p.proxy.weight, 0);
    let rand = Math.random() * totalWeight;

    for (const p of available) {
      rand -= p.proxy.weight;
      if (rand <= 0) return p;
    }
    return available[available.length - 1];
  }
}

const STRATEGIES: Record<ProxyStrategy, () => RotationStrategy> = {
  'round-robin': () => new RoundRobinStrategy(),
  'random': () => new RandomStrategy(),
  'weighted': () => new WeightedStrategy(),
};

// ── ProxyManager ─────────────────────────────────────

export class ProxyManager {
  private pool: ProxyHealth[] = [];
  private strategy: RotationStrategy;
  private config: ProxyConfigBlock;
  private healthCheckTimer: ReturnType<typeof setInterval> | null = null;

  constructor(config: ProxyConfigBlock) {
    this.config = config;
    this.strategy = STRATEGIES[config.strategy]();
  }

  /**
   * Cargar proxies desde archivo JSON
   */
  async loadFromFile(filePath: string): Promise<void> {
    const fullPath = path.resolve(process.cwd(), filePath);

    if (!fs.existsSync(fullPath)) {
      log.warn(`Archivo de proxies no encontrado: ${fullPath}`);
      return;
    }

    const data: ProxiesFile = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));

    this.pool = data.proxies.map(proxy => ({
      proxy,
      alive: true,
      latency: 0,
      lastChecked: 0,
      consecutiveFails: 0,
      blacklistedUntil: 0,
      totalRequests: 0,
      successfulRequests: 0,
    }));

    log.info(`${this.pool.length} proxies cargados desde ${filePath}`);

    if (this.config.validateOnStart && this.pool.length > 0) {
      await this.healthCheckAll();
    }
  }

  /**
   * Agregar un proxy manualmente
   */
  addProxy(entry: ProxyEntry): void {
    this.pool.push({
      proxy: entry,
      alive: true,
      latency: 0,
      lastChecked: 0,
      consecutiveFails: 0,
      blacklistedUntil: 0,
      totalRequests: 0,
      successfulRequests: 0,
    });
  }

  /**
   * Obtener el siguiente proxy según la estrategia
   */
  getNext(): ProxyEntry | null {
    if (this.pool.length === 0) return null;

    const selected = this.strategy.select(this.pool);
    if (!selected) {
      log.warn('No hay proxies disponibles en el pool');
      return null;
    }

    selected.totalRequests++;
    return selected.proxy;
  }

  /**
   * Reportar resultado de uso de un proxy
   */
  reportResult(proxyUrl: string, success: boolean, latency?: number): void {
    const health = this.pool.find(p => p.proxy.url === proxyUrl);
    if (!health) return;

    if (success) {
      health.successfulRequests++;
      health.consecutiveFails = 0;
      if (latency) health.latency = latency;
    } else {
      health.consecutiveFails++;

      if (health.consecutiveFails >= 3) {
        health.blacklistedUntil = now() + this.config.blacklistDuration * 1000;
        health.alive = false;
        log.warn(`Proxy blacklisted: ${proxyUrl} (${health.consecutiveFails} fallos consecutivos)`);
      }
    }
  }

  /**
   * Crear agente HTTP/HTTPS/SOCKS para axios
   */
  createAgent(proxy: ProxyEntry): HttpProxyAgent<string> | HttpsProxyAgent<string> | SocksProxyAgent {
    let proxyUrl = proxy.url;

    if (proxy.auth) {
      const url = new URL(proxyUrl);
      url.username = proxy.auth.username;
      url.password = proxy.auth.password;
      proxyUrl = url.toString();
    }

    switch (proxy.protocol) {
      case 'socks5':
        return new SocksProxyAgent(proxyUrl);
      case 'https':
        return new HttpsProxyAgent(proxyUrl);
      case 'http':
      default:
        return new HttpProxyAgent(proxyUrl);
    }
  }

  /**
   * Health check de todos los proxies
   */
  async healthCheckAll(): Promise<void> {
    log.info('Iniciando health check de proxies...');
    const checkUrl = 'https://httpbin.org/ip';

    const results = await Promise.allSettled(
      this.pool.map(async (health) => {
        const start = now();
        try {
          const agent = this.createAgent(health.proxy);
          await axios.get(checkUrl, {
            httpAgent: agent,
            httpsAgent: agent,
            timeout: 10000,
          });
          health.alive = true;
          health.latency = now() - start;
          health.lastChecked = now();
          health.consecutiveFails = 0;
          health.blacklistedUntil = 0;
        } catch {
          health.alive = false;
          health.lastChecked = now();
          health.consecutiveFails++;
        }
      }),
    );

    const alive = this.pool.filter(p => p.alive).length;
    log.info(`Health check completo: ${alive}/${this.pool.length} proxies activos`);
  }

  /**
   * Iniciar health checks periódicos
   */
  startHealthChecks(): void {
    if (this.healthCheckTimer) return;

    this.healthCheckTimer = setInterval(
      () => this.healthCheckAll(),
      this.config.healthCheckInterval * 1000,
    );
  }

  /**
   * Detener health checks
   */
  stopHealthChecks(): void {
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = null;
    }
  }

  /**
   * Obtener estadísticas del pool
   */
  getStats(): {
    total: number;
    alive: number;
    blacklisted: number;
    avgLatency: number;
    successRate: number;
  } {
    const alive = this.pool.filter(p => p.alive && p.blacklistedUntil < now());
    const blacklisted = this.pool.filter(p => p.blacklistedUntil >= now());

    const totalReqs = this.pool.reduce((s, p) => s + p.totalRequests, 0);
    const successReqs = this.pool.reduce((s, p) => s + p.successfulRequests, 0);
    const latencies = alive.filter(p => p.latency > 0).map(p => p.latency);
    const avgLatency = latencies.length > 0
      ? latencies.reduce((a, b) => a + b, 0) / latencies.length
      : 0;

    return {
      total: this.pool.length,
      alive: alive.length,
      blacklisted: blacklisted.length,
      avgLatency: Math.round(avgLatency),
      successRate: totalReqs > 0 ? (successReqs / totalReqs) * 100 : 100,
    };
  }

  /**
   * ¿Hay proxies disponibles?
   */
  hasProxies(): boolean {
    return this.pool.some(p => p.alive && p.blacklistedUntil < now());
  }

  get poolSize(): number {
    return this.pool.length;
  }
}
