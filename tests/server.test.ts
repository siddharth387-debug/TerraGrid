import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApiApp } from '../server/app.ts';
import { geocodeQuery, haversineKm } from '../server/connectors.ts';
import { formatDeterministicSiteReport, sanitizeLlmFormatting } from '../server/orchestrator.ts';
import { spatialCache } from '../server/spatialCache.ts';
import type { EnrichedSpatialPayload } from '../src/types/terragrid.ts';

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

test('formatDeterministicSiteReport includes plain-English explanation in beginner mode and preserves technical telemetry in both modes', () => {
  const samplePayload: EnrichedSpatialPayload = {
    coordinates: { lat: 35.011, lon: -117.328 },
    locationLabel: 'Mojave Desert, California',
    radiusKm: 120,
    nasaPower: {
      lat: 35.011,
      lon: -117.328,
      annualGhiKwhM2Day: 5.81,
      annualClearSkyKwhM2Day: 6.9,
      annualWindSpeed50m: 5.8,
      annualWindSpeed10m: 4.5,
      annualTempC: 17.8,
      monthly: [],
      source: 'NASA POWER Solar & Wind API',
      dataQuality: 'live',
      cached: false,
      fetchedAt: new Date().toISOString(),
    },
    nrelResource: {
      lat: 35.011,
      lon: -117.328,
      solarResourceClass: 'Class 1 · Exceptional Solar',
      windResourceClass: 'Class 2–3 · Moderate Wind',
      pvCapacityFactorPct: 27.1,
      windCapacityFactorPct: 12.7,
      estimatedPvYieldMwhPerMw: 2374,
      estimatedWindYieldMwhPerMw: 1113,
      optimalTiltDeg: 29,
      estimatedSolarLcoeUsdMwh: 36.3,
      estimatedWindLcoeUsdMwh: 105.4,
      hybridSuitabilityIndex: 51,
      solarRating: 'High',
      windRating: 'Moderate',
      primaryResource: 'Solar-Dominant',
      verdictSummary: 'Solar-Dominant',
      source: 'NREL Resource Yield Model',
      dataQuality: 'modeled',
      cached: false,
    },
    powerPlants: [
      {
        id: 'GEM-US-102',
        name: 'Mojave Solar Project',
        fuelType: 'Solar',
        capacityMw: 280,
        status: 'Operating',
        country: 'United States',
        lat: 35.012,
        lon: -117.328,
        distanceKm: 0.1,
        source: 'Global Energy Monitor Plant DB',
      },
    ],
    substations: [
      {
        id: 'SUB-CA-01',
        name: 'Kramer Junction 230kV',
        voltageKv: 230,
        operator: 'SCE',
        substationType: 'Transmission',
        lat: 34.994,
        lon: -117.541,
        distanceKm: 19.5,
        source: 'Grid Substation Registry',
      },
    ],
    cacheSummary: { hits: 0, misses: 5 },
  };

  const beginnerText = formatDeterministicSiteReport(samplePayload, 'beginner');
  assert.match(beginnerText, /In Plain English \(For Beginners\)/);
  assert.match(beginnerText, /5\.81 kWh\/m²\/day/);
  assert.match(beginnerText, /27\.1%/);
  assert.match(beginnerText, /Kramer Junction 230kV/);

  const engineerText = formatDeterministicSiteReport(samplePayload, 'engineer');
  assert.doesNotMatch(engineerText, /In Plain English \(For Beginners\)/);
  assert.match(engineerText, /Solar & Wind Resource Summary/);
  assert.match(engineerText, /5\.81 kWh\/m²\/day/);
  assert.match(engineerText, /Kramer Junction 230kV/);
});

test('sanitizeLlmFormatting converts LaTeX unit blocks into plain Unicode text', () => {
  const raw =
    'GHI: $5.41\\text{ kWh/m}^2\\text{/day}$, Temp: $27.85^\\circ\\text{C}$, LCOE: $\\$39.9\\text{/MWh}$, CF: $24.7\\%$';
  const cleaned = sanitizeLlmFormatting(raw);
  assert.equal(
    cleaned,
    'GHI: 5.41 kWh/m²/day, Temp: 27.85°C, LCOE: $39.9/MWh, CF: 24.7%'
  );
});
