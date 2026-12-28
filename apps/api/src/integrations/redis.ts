import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

interface CacheEntry {
  value: string;
  expiresAt: number;
}

class MemoryFallbackCache {
  private readonly store = new Map<string, CacheEntry>();

  async get(key: string): Promise<string | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  async ping(): Promise<boolean> {
    return true;
  }
}

class RedisCacheService {
  private client: Redis | null = null;
  private readonly memory = new MemoryFallbackCache();
  private connected = false;

  constructor() {
    if (env.REDIS_ENABLED && env.NODE_ENV !== 'test') {
      try {
        this.client = new Redis(env.REDIS_URL, {
          lazyConnect: true,
          maxRetriesPerRequest: 2,
          enableOfflineQueue: false,
          retryStrategy: (times) => Math.min(times * 200, 2000),
        });
        this.client.on('connect', () => {
          this.connected = true;
          logger.info({}, 'Redis connected');
        });
        this.client.on('error', (err) => {
          this.connected = false;
          logger.warn({ err: err.message }, 'Redis error — falling back to in-memory cache');
        });
      } catch (err) {
        logger.warn({ err: String(err) }, 'Redis initialization skipped');
      }
    }
  }

  async connect(): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.connect();
      this.connected = true;
    } catch {
      this.connected = false;
    }
  }

  async get(key: string): Promise<string | null> {
    if (this.client && this.connected) {
      try {
        return await this.client.get(key);
      } catch {
        this.connected = false;
      }
    }
    return this.memory.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (this.client && this.connected) {
      try {
        await this.client.set(key, value, 'EX', ttlSeconds);
        return;
      } catch {
        this.connected = false;
      }
    }
    await this.memory.set(key, value, ttlSeconds);
  }

  async del(key: string): Promise<void> {
    if (this.client && this.connected) {
      try {
        await this.client.del(key);
        return;
      } catch {
        this.connected = false;
      }
    }
    await this.memory.del(key);
  }

  async health(): Promise<{ ok: boolean; mode: 'redis' | 'memory_fallback' }> {
    if (this.client && this.connected) {
      try {
        const res = await this.client.ping();
        if (res === 'PONG') return { ok: true, mode: 'redis' };
      } catch {
        this.connected = false;
      }
    }
    return { ok: true, mode: 'memory_fallback' };
  }

  async close(): Promise<void> {
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect();
      }
      this.client = null;
      this.connected = false;
    }
  }
}

export const cache = new RedisCacheService();
