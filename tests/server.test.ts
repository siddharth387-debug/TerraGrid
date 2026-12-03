import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApiApp } from '../server/app.ts';
import { geocodeQuery, haversineKm } from '../server/connectors.ts';
import { spatialCache } from '../server/spatialCache.ts';

async function withServer(run: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = createApiApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const addr = server.address() as AddressInfo;
    await run(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test('haversineKm computes accurate geodesic distance', () => {
  const km = haversineKm(27.539, 71.915, 27.512, 71.884);
  assert.ok(km > 3 && km < 5, `Expected ~4.3 km, got ${km}`);
  assert.equal(haversineKm(35.011, -117.328, 35.011, -117.328), 0);
});

test('geocodeQuery resolves Tirunelveli including fallback matching', async () => {
  const geo = await geocodeQuery('tirunelveli');
  assert.ok(geo.results.length > 0);
  const first = geo.results[0];
  assert.ok(first.lat > 8 && first.lat < 9.5, `Expected Tirunelveli lat ~8.7, got ${first.lat}`);
  assert.ok(first.lon > 77 && first.lon < 78.5, `Expected Tirunelveli lon ~77.7, got ${first.lon}`);
});

test('spatialCache tracks entries, hits, misses, and clear', () => {
  spatialCache.clear();
  const miss = spatialCache.get('nonexistent-key');
  assert.equal(miss, null);

  spatialCache.set('test:27.54,71.92', 'Test Connector', '27.54,71.92', { ok: true }, 'test preview');
  const hit = spatialCache.get<{ ok: boolean }>('test:27.54,71.92');
  assert.deepEqual(hit, { ok: true });

  const stats = spatialCache.getStats();
  assert.equal(stats.totalEntries, 1);
  assert.ok(stats.totalHits >= 1);
  assert.ok(stats.totalMisses >= 1);

  const cleared = spatialCache.clear();
  assert.equal(cleared, 1);
  assert.equal(spatialCache.getStats().totalEntries, 0);
});

test('API health, hubs, validation, and security headers', async () => {
  await withServer(async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    const health = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(health.status, 'ok');
    assert.equal(typeof health.geminiConfigured, 'boolean');
    assert.equal(typeof health.cacheClearProtected, 'boolean');

    const hubsRes = await fetch(`${baseUrl}/api/hubs`);
    assert.equal(hubsRes.status, 200);
    const hubsPayload = (await hubsRes.json()) as { hubs: Array<{ name: string }> };
    assert.ok(Array.isArray(hubsPayload.hubs) && hubsPayload.hubs.length >= 5);

    const badSpatial = await fetch(`${baseUrl}/api/spatial-intel?lat=999&lon=0`);
    assert.equal(badSpatial.status, 400);

    const emptyChat = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '   ' }),
    });
    assert.equal(emptyChat.status, 400);

    const unknownApi = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(unknownApi.status, 404);
  });
});

test('DELETE /api/cache enforces ADMIN_API_KEY when configured and rate limits /api/chat', async () => {
  const prevAdmin = process.env.ADMIN_API_KEY;
  const prevLimit = process.env.CHAT_RATE_LIMIT_PER_MIN;
  process.env.ADMIN_API_KEY = 'secret-proposal-key';
  process.env.CHAT_RATE_LIMIT_PER_MIN = '5';

  try {
    await withServer(async (baseUrl) => {
      const unauth = await fetch(`${baseUrl}/api/cache`, { method: 'DELETE' });
      assert.equal(unauth.status, 401);

      const auth = await fetch(`${baseUrl}/api/cache`, {
        method: 'DELETE',
        headers: { 'x-admin-key': 'secret-proposal-key' },
      });
      assert.equal(auth.status, 200);

      // First 5 requests pass rate limiter (returning 400 due to empty body); 6th hits 429
      for (let i = 0; i < 5; i++) {
        const res = await fetch(`${baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: '' }),
        });
        assert.equal(res.status, 400);
      }
      const limited = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '' }),
      });
      assert.equal(limited.status, 429);
      assert.ok(limited.headers.get('retry-after'));
    });
  } finally {
    if (prevAdmin === undefined) delete process.env.ADMIN_API_KEY;
    else process.env.ADMIN_API_KEY = prevAdmin;

    if (prevLimit === undefined) delete process.env.CHAT_RATE_LIMIT_PER_MIN;
    else process.env.CHAT_RATE_LIMIT_PER_MIN = prevLimit;
  }
});
