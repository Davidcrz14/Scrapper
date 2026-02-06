// ═══════════════════════════════════════════════════════
// Tests - ProxyManager
// ═══════════════════════════════════════════════════════

import { ProxyManager } from '../src/proxy/manager';
import { ProxyEntry, ProxyConfigBlock } from '../src/types';

const DEFAULT_CONFIG: ProxyConfigBlock = {
  strategy: 'round-robin',
  validateOnStart: false, // no validar en tests
  healthCheckInterval: 300,
  blacklistDuration: 10,
  minPoolSize: 1,
  protocols: ['http', 'https'],
};

function makeProxy(url: string, weight = 10): ProxyEntry {
  return {
    url,
    protocol: 'http',
    country: 'US',
    weight,
    auth: null,
  };
}

describe('ProxyManager', () => {
  let manager: ProxyManager;

  beforeEach(() => {
    manager = new ProxyManager(DEFAULT_CONFIG);
  });

  afterEach(() => {
    manager.stopHealthChecks();
  });

  it('pool vacío retorna null', () => {
    expect(manager.getNext()).toBeNull();
  });

  it('agregar proxy y obtenerlo', () => {
    manager.addProxy(makeProxy('http://proxy1:8080'));

    const proxy = manager.getNext();
    expect(proxy).not.toBeNull();
    expect(proxy!.url).toBe('http://proxy1:8080');
  });

  describe('Round Robin', () => {
    it('rota entre proxies', () => {
      manager.addProxy(makeProxy('http://p1:80'));
      manager.addProxy(makeProxy('http://p2:80'));
      manager.addProxy(makeProxy('http://p3:80'));

      const first = manager.getNext();
      const second = manager.getNext();
      const third = manager.getNext();
      const fourth = manager.getNext(); // vuelve al inicio

      expect(first!.url).toBe('http://p1:80');
      expect(second!.url).toBe('http://p2:80');
      expect(third!.url).toBe('http://p3:80');
      expect(fourth!.url).toBe('http://p1:80');
    });
  });

  describe('Random strategy', () => {
    it('devuelve un proxy del pool', () => {
      const randomManager = new ProxyManager({ ...DEFAULT_CONFIG, strategy: 'random' });
      randomManager.addProxy(makeProxy('http://p1:80'));
      randomManager.addProxy(makeProxy('http://p2:80'));

      const proxy = randomManager.getNext();
      expect(proxy).not.toBeNull();
      expect(['http://p1:80', 'http://p2:80']).toContain(proxy!.url);

      randomManager.stopHealthChecks();
    });
  });

  describe('Blacklisting', () => {
    it('blacklistea proxy tras 3 fallos consecutivos', () => {
      manager.addProxy(makeProxy('http://bad:80'));
      manager.addProxy(makeProxy('http://good:80'));

      manager.reportResult('http://bad:80', false);
      manager.reportResult('http://bad:80', false);
      manager.reportResult('http://bad:80', false); // 3 fallos → blacklist

      // El siguiente proxy debería ser 'good'
      const next = manager.getNext();
      expect(next!.url).toBe('http://good:80');
    });

    it('resetea fallos con éxito', () => {
      manager.addProxy(makeProxy('http://proxy:80'));

      manager.reportResult('http://proxy:80', false);
      manager.reportResult('http://proxy:80', false);
      manager.reportResult('http://proxy:80', true); // éxito resetea

      // No debería estar blacklisted
      const proxy = manager.getNext();
      expect(proxy).not.toBeNull();
      expect(proxy!.url).toBe('http://proxy:80');
    });
  });

  describe('Stats', () => {
    it('reporta estadísticas correctas', () => {
      manager.addProxy(makeProxy('http://p1:80'));
      manager.addProxy(makeProxy('http://p2:80'));

      manager.getNext(); // p1
      manager.reportResult('http://p1:80', true, 100);
      manager.getNext(); // p2
      manager.reportResult('http://p2:80', false);

      const stats = manager.getStats();
      expect(stats.total).toBe(2);
      expect(stats.successRate).toBe(50);
    });
  });

  it('hasProxies responde correctamente', () => {
    expect(manager.hasProxies()).toBe(false);

    manager.addProxy(makeProxy('http://p1:80'));
    expect(manager.hasProxies()).toBe(true);
  });
});
