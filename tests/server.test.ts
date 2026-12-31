import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApiApp } from '../server/app.ts';
import { geocodeQuery, fetchNasaPowerSolarWind, haversineKm } from '../server/connectors.ts';
import {
  formatDeterministicSiteReport,
  type GeminiModelsClient,
  getOrderedModelFallbackChain,
  resetModelCooldowns,
  runTerraGridOrchestrator,
  sanitizeLlmFormatting,
} from '../server/orchestrator.ts';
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
  assert.match(engineerText, /Engineering Site Assessment:/);
  assert.match(engineerText, /Site Telemetry & Resource Classification/);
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

test('runTerraGridOrchestrator propagates tool radiusKm and enforces engineer prompt rules', async () => {
  let callCount = 0;
  let capturedSystemInstruction = '';
  let capturedUserPrompt = '';

  const mockAi = {
    models: {
      generateContent: async (req: {
        contents: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
        config?: { systemInstruction?: string };
      }) => {
        callCount += 1;
        if (callCount === 1) {
          capturedSystemInstruction = String(req.config?.systemInstruction || '');
          capturedUserPrompt = String(req.contents[req.contents.length - 1]?.parts?.[0]?.text || '');
          return {
            candidates: [{ content: { role: 'model', parts: [] } }],
            functionCalls: [
              {
                id: 'call-1',
                name: 'search_gem_power_plants',
                args: { lat: 35.011, lon: -117.328, radiusKm: 150 },
              },
            ],
          };
        }
        return {
          text: '### Engineering Assessment\nSolar GHI: $5.81\\text{ kWh/m}^2\\text{/day}$.',
          functionCalls: [],
        };
      },
    },
  } as unknown as GeminiModelsClient;

  const result = await runTerraGridOrchestrator(
    {
      message: 'Search plants within 150 km',
      history: [],
      activeCoordinates: { lat: 35.011, lon: -117.328 },
      audienceMode: 'engineer',
    },
    mockAi
  );

  assert.equal(callCount, 2);
  assert.match(capturedSystemInstruction, /STRICT ENGINEERING MODE/);
  assert.match(capturedUserPrompt, /\[MODE: STRICT ENGINEERING BRIEF/);
  assert.equal(result.spatialPayload?.radiusKm, 150);
  assert.equal(result.toolTraces.length, 1);
  assert.equal(result.toolTraces[0].toolName, 'search_gem_power_plants');
  assert.match(result.reply, /5\.81 kWh\/m²\/day/);
});

test('runTerraGridOrchestrator falls back cleanly on 503 outage and extracts lowercase city names', async () => {
  const failingAi = {
    models: {
      generateContent: async () => {
        throw new Error('503 Service Unavailable: high demand');
      },
    },
  } as unknown as GeminiModelsClient;

  const result = await runTerraGridOrchestrator(
    {
      message: 'check solar potential in tirunelveli please',
      history: [],
      activeCoordinates: { lat: 35.011, lon: -117.328 },
      audienceMode: 'beginner',
    },
    failingAi
  );

  assert.ok(result.spatialPayload);
  assert.ok(
    result.spatialPayload.coordinates.lat > 8 && result.spatialPayload.coordinates.lat < 9.5,
    `Expected Tirunelveli lat ~8.7, got ${result.spatialPayload.coordinates.lat}`
  );
  assert.match(result.reply, /In Plain English \(For Beginners\)/);
  assert.doesNotMatch(result.reply, /503 Service Unavailable/);
});

test('runTerraGridOrchestrator replies warmly to "hi" without geocoding as a place and supports reverse_geocode_location', async () => {
  const failingAi = {
    models: {
      generateContent: async () => {
        throw new Error('503 Service Unavailable: high demand');
      },
    },
  } as unknown as GeminiModelsClient;

  const greetingResult = await runTerraGridOrchestrator(
    {
      message: 'hi',
      history: [],
      activeCoordinates: { lat: 35.011, lon: -117.328 },
      audienceMode: 'beginner',
    },
    failingAi
  );

  assert.equal(greetingResult.toolTraces.length, 0);
  assert.equal(greetingResult.spatialPayload, undefined);
  assert.match(greetingResult.reply, /TerraGrid AI/);
  assert.match(greetingResult.reply, /Amber dots/);

  let step = 0;
  const reverseAi = {
    models: {
      generateContent: async () => {
        step += 1;
        if (step === 1) {
          return {
            candidates: [{ content: { role: 'model', parts: [] } }],
            functionCalls: [
              {
                id: 'rev-1',
                name: 'reverse_geocode_location',
                args: { lat: 12.2266, lon: 79.0746 },
              },
            ],
          };
        }
        return {
          text: 'You are currently pinned in Tiruvannamalai district, Tamil Nadu, India!',
          functionCalls: [],
        };
      },
    },
  } as unknown as GeminiModelsClient;

  const districtResult = await runTerraGridOrchestrator(
    {
      message: 'Which district is this on the map?',
      history: [],
      activeCoordinates: { lat: 12.2266, lon: 79.0746 },
      audienceMode: 'beginner',
    },
    reverseAi
  );

  assert.equal(districtResult.toolTraces.length, 1);
  assert.equal(districtResult.toolTraces[0].toolName, 'reverse_geocode_location');
  assert.ok(districtResult.spatialPayload?.locationLabel);
  assert.match(districtResult.reply, /Tiruvannamalai/);
});

test('model cooldown reorders failing models behind healthy models while preserving every fallback', async () => {
  resetModelCooldowns();
  const initialChain = getOrderedModelFallbackChain();
  assert.ok(initialChain.length >= 3);
  const firstModel = initialChain[0];
  const secondModel = initialChain[1];

  const seenModels: string[] = [];
  const partialAi = {
    models: {
      generateContent: async (req: { model: string }) => {
        seenModels.push(req.model);
        if (req.model === firstModel) {
          throw new Error('503 Service Unavailable');
        }
        return {
          text: 'Direct greeting from TerraGrid AI!',
          functionCalls: [],
        };
      },
    },
  } as unknown as GeminiModelsClient;

  // Turn 1 hits firstModel (503) -> falls back to secondModel -> cools down firstModel
  await runTerraGridOrchestrator(
    {
      message: 'hi',
      history: [],
      activeCoordinates: { lat: 35.011, lon: -117.328 },
      audienceMode: 'beginner',
    },
    partialAi
  );
  assert.deepEqual(seenModels, [firstModel, secondModel]);

  const reordered = getOrderedModelFallbackChain();
  assert.equal(reordered.length, initialChain.length, 'No fallback model may be removed');
  assert.equal(reordered[0], secondModel);
  assert.equal(reordered[reordered.length - 1], firstModel);

  // Turn 2 starts directly on secondModel without wasting time on cooled-down firstModel
  seenModels.length = 0;
  await runTerraGridOrchestrator(
    {
      message: 'hello',
      history: [],
      activeCoordinates: { lat: 35.011, lon: -117.328 },
      audienceMode: 'beginner',
    },
    partialAi
  );
  assert.deepEqual(seenModels, [secondModel]);

  resetModelCooldowns();
});

test('single-site query pre-enriches spatial telemetry and completes in one LLM call', async () => {
  resetModelCooldowns();
  spatialCache.clear();
  let llmCalls = 0;
  let capturedPrompt = '';

  const oneShotAi = {
    models: {
      generateContent: async (req: { contents: Array<{ parts: Array<{ text?: string }> }> }) => {
        llmCalls += 1;
        const last = req.contents[req.contents.length - 1];
        capturedPrompt = last?.parts?.map((p) => p.text || '').join(' ') || '';
        return {
          text: '### Site Telemetry & Resource Classification\nPreloaded Mojave assessment complete.',
          functionCalls: [],
        };
      },
    },
  } as unknown as GeminiModelsClient;

  const result = await runTerraGridOrchestrator(
    {
      message: 'Evaluate solar and wind potential for this site',
      history: [],
      activeCoordinates: { lat: 35.011, lon: -117.328 },
      audienceMode: 'engineer',
    },
    oneShotAi
  );

  assert.equal(llmCalls, 1, 'Expected single Gemini round-trip with preloaded telemetry');
  assert.match(capturedPrompt, /PRELOADED VERIFIED SITE TELEMETRY/);
  assert.ok(result.spatialPayload?.nasaPower);
  assert.ok(result.spatialPayload?.nrelResource);
  assert.ok(result.toolTraces.length >= 4);

  // Concurrent NASA POWER calls for an uncached cell return consistent results via in-flight deduplication
  spatialCache.clear();
  const [n1, n2] = await Promise.all([
    fetchNasaPowerSolarWind(10.0728, 78.7795),
    fetchNasaPowerSolarWind(10.0728, 78.7795),
  ]);
  assert.equal(n1.annualGhiKwhM2Day, n2.annualGhiKwhM2Day);
  assert.equal(n2.cached, true);
});

test('runTerraGridOrchestrator isolates opposite-mode history when switching between beginner and engineer mid-chat', async () => {
  resetModelCooldowns();
  let capturedContents: Array<{ role?: string; parts?: Array<{ text?: string }> }> = [];

  const captureAi = {
    models: {
      generateContent: async (req: {
        contents: Array<{ role?: string; parts?: Array<{ text?: string }> }>;
      }) => {
        capturedContents = req.contents;
        return {
          text: 'Mode-aligned response ready.',
          functionCalls: [],
        };
      },
    },
  } as unknown as GeminiModelsClient;

  // Switch from beginner -> engineer in same thread
  await runTerraGridOrchestrator(
    {
      message: 'Evaluate solar and wind potential here',
      history: [
        { role: 'user', content: 'Check solar here', audienceMode: 'beginner' },
        {
          role: 'assistant',
          content: 'Hey there! Sunshine is strong here.\n### In Plain English\nThink of GHI like sunlight...',
          audienceMode: 'beginner',
        },
      ],
      activeCoordinates: { lat: 35.011, lon: -117.328 },
      audienceMode: 'engineer',
    },
    captureAi
  );

  const engineerHistoryText = capturedContents
    .slice(0, -1)
    .map((c) => c.parts?.map((p) => p.text || '').join(' '))
    .join('\n');
  assert.doesNotMatch(engineerHistoryText, /Think of GHI like sunlight/);
  assert.match(engineerHistoryText, /strictly follow ENGINEER mode/);
  const lastEngineerPrompt = capturedContents[capturedContents.length - 1]?.parts?.[0]?.text || '';
  assert.match(lastEngineerPrompt, /STRICT ENGINEERING BRIEF/);

  // Switch from engineer -> beginner in same thread
  await runTerraGridOrchestrator(
    {
      message: 'Evaluate solar and wind potential here',
      history: [
        { role: 'user', content: 'Evaluate telemetry', audienceMode: 'engineer' },
        {
          role: 'assistant',
          content: '### Site Telemetry & Resource Classification\nGHI 5.81 kWh/m²/day.',
          audienceMode: 'engineer',
        },
      ],
      activeCoordinates: { lat: 35.011, lon: -117.328 },
      audienceMode: 'beginner',
    },
    captureAi
  );

  const beginnerHistoryText = capturedContents
    .slice(0, -1)
    .map((c) => c.parts?.map((p) => p.text || '').join(' '))
    .join('\n');
  assert.doesNotMatch(beginnerHistoryText, /Site Telemetry & Resource Classification/);
  assert.match(beginnerHistoryText, /strictly follow BEGINNER mode/);
  const lastBeginnerPrompt = capturedContents[capturedContents.length - 1]?.parts?.[0]?.text || '';
  assert.match(lastBeginnerPrompt, /MODE: BEGINNER-FRIENDLY/);
  assert.match(lastBeginnerPrompt, /Format Check: BEGINNER-FRIENDLY/);
});

test('runTerraGridOrchestrator treats deadline errors as transient and falls back cleanly', async () => {
  resetModelCooldowns();
  const seenModels: string[] = [];
  const deadlineThenSuccessAi = {
    models: {
      generateContent: async (req: { model: string }) => {
        seenModels.push(req.model);
        if (seenModels.length === 1) {
          throw new Error('504 DEADLINE_EXCEEDED: Request deadline exceeded');
        }
        return {
          text: 'Recovered cleanly after deadline on primary model.',
          functionCalls: [],
        };
      },
    },
  } as unknown as GeminiModelsClient;

  const result = await runTerraGridOrchestrator(
    {
      message: 'hi',
      history: [],
      activeCoordinates: { lat: 35.011, lon: -117.328 },
      audienceMode: 'beginner',
    },
    deadlineThenSuccessAi
  );

  assert.equal(seenModels.length, 2);
  assert.match(result.reply, /Recovered cleanly/);
  resetModelCooldowns();
});
