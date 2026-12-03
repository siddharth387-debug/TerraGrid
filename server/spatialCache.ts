import type { SpatialCacheEntry, SpatialCacheStats } from '../src/types/terragrid.ts';

interface CacheRecord<T> {
  key: string;
  connector: string;
  gridCell: string;
  value: T;
  hits: number;
  createdAtMs: number;
  expiresAtMs: number;
  sizeBytes: number;
  preview: string;
}

const DEFAULT_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_ENTRIES = 250;

class SpatialCacheService {
  private store = new Map<string, CacheRecord<unknown>>();
  private totalHits = 0;
  private totalMisses = 0;

  public formatGridCell(lat: number, lon: number, precision = 2): string {
    return `${lat.toFixed(precision)},${lon.toFixed(precision)}`;
  }

  public get<T>(key: string): T | null {
    const record = this.store.get(key);
    const now = Date.now();
    if (!record) {
      this.totalMisses += 1;
      return null;
    }
    if (now > record.expiresAtMs) {
      this.store.delete(key);
      this.totalMisses += 1;
      return null;
    }
    record.hits += 1;
    this.totalHits += 1;
    return record.value as T;
  }

  public set<T>(
    key: string,
    connector: string,
    gridCell: string,
    value: T,
    preview: string,
    ttlMs: number = DEFAULT_TTL_MS
  ): void {
    if (this.store.size >= MAX_ENTRIES) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) {
        this.store.delete(oldestKey);
      }
    }
    const serialized = JSON.stringify(value);
    const now = Date.now();
    this.store.set(key, {
      key,
      connector,
      gridCell,
      value,
      hits: 0,
      createdAtMs: now,
      expiresAtMs: now + ttlMs,
      sizeBytes: Buffer.byteLength(serialized, 'utf8'),
      preview,
    });
  }

  public clear(): number {
    const count = this.store.size;
    this.store.clear();
    return count;
  }

  public getStats(): SpatialCacheStats {
    const now = Date.now();
    const entries: SpatialCacheEntry[] = [];

    for (const [key, record] of this.store.entries()) {
      if (now > record.expiresAtMs) {
        this.store.delete(key);
        continue;
      }
      entries.push({
        key,
        connector: record.connector,
        gridCell: record.gridCell,
        hits: record.hits,
        createdAt: new Date(record.createdAtMs).toISOString(),
        expiresAt: new Date(record.expiresAtMs).toISOString(),
        ttlRemainingSec: Math.max(0, Math.round((record.expiresAtMs - now) / 1000)),
        sizeBytes: record.sizeBytes,
        preview: record.preview,
      });
    }

    entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const totalRequests = this.totalHits + this.totalMisses;
    const hitRatePct = totalRequests > 0 ? Math.round((this.totalHits / totalRequests) * 1000) / 10 : 0;

    return {
      totalEntries: entries.length,
      totalHits: this.totalHits,
      totalMisses: this.totalMisses,
      hitRatePct,
      entries,
    };
  }
}

export const spatialCache = new SpatialCacheService();
