import 'dotenv/config';
import express from 'express';
import {
  fetchNasaPowerSolarWind,
  fetchNrelResourceData,
  geocodeQuery,
  getEnrichedSpatialIntel,
  queryGridSubstations,
  reverseGeocode,
  searchGemPowerPlants,
} from './connectors.ts';
import { PRESET_ENERGY_HUBS } from './data/energyCatalog.ts';
import type { AudienceMode } from '../src/types/terragrid.ts';
import { runTerraGridOrchestrator } from './orchestrator.ts';
import { spatialCache } from './spatialCache.ts';

function parseCoord(raw: unknown, min: number, max: number): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

interface RateBucket {
  count: number;
  resetAtMs: number;
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateBucket>();

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const existing = buckets.get(clientIp);

    if (!existing || now >= existing.resetAtMs) {
      if (buckets.size >= 1000) {
        for (const [key, bucket] of buckets.entries()) {
          if (now >= bucket.resetAtMs) buckets.delete(key);
        }
      }
      buckets.set(clientIp, { count: 1, resetAtMs: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Rate limit exceeded. Please retry in ${retryAfterSec}s.`,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const chatLimitPerMin = Math.max(5, Number(process.env.CHAT_RATE_LIMIT_PER_MIN) || 20);
  const chatRateLimiter = createRateLimiter(chatLimitPerMin, 60_000);
  const connectorTestLimiter = createRateLimiter(30, 60_000);
  const cacheDeleteLimiter = createRateLimiter(10, 60_000);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'TerraGrid AI Gateway',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      nrelKeyConfigured: Boolean(process.env.NREL_API_KEY),
      cacheClearProtected: Boolean(process.env.ADMIN_API_KEY),
    });
  });

  app.get('/api/hubs', (_req, res) => {
    res.json({ hubs: PRESET_ENERGY_HUBS });
  });

  app.get('/api/geocode', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 180) : '';
    try {
      const result = await geocodeQuery(q);
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Geocoding failed' });
    }
  });

  app.get('/api/reverse-geocode', async (req, res) => {
    const lat = parseCoord(req.query.lat, -90, 90);
    const lon = parseCoord(req.query.lon, -180, 180);
    if (lat === null || lon === null) {
      res.status(400).json({ error: 'Valid lat (-90..90) and lon (-180..180) are required.' });
      return;
    }
    try {
      const result = await reverseGeocode(lat, lon);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Reverse geocoding failed' });
    }
  });

  app.get('/api/spatial-intel', async (req, res) => {
    const lat = parseCoord(req.query.lat, -90, 90);
    const lon = parseCoord(req.query.lon, -180, 180);
    const radiusRaw = req.query.radiusKm ? Number(req.query.radiusKm) : 120;
    const radiusKm = Number.isFinite(radiusRaw) ? Math.min(350, Math.max(10, radiusRaw)) : 120;

    if (lat === null || lon === null) {
      res.status(400).json({ error: 'Valid lat (-90..90) and lon (-180..180) are required.' });
      return;
    }

    try {
      const payload = await getEnrichedSpatialIntel(lat, lon, radiusKm);
      res.json(payload);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch spatial intelligence' });
    }
  });

  app.post('/api/chat', chatRateLimiter, async (req, res) => {
    const body = req.body as {
      message?: unknown;
      history?: Array<{ role: 'user' | 'assistant'; content: string; audienceMode?: AudienceMode }>;
      activeCoordinates?: { lat?: unknown; lon?: unknown };
      audienceMode?: unknown;
    };

    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 2000) : '';
    if (!message) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }

    const audienceMode: AudienceMode =
      body?.audienceMode === 'engineer' ? 'engineer' : 'beginner';
    const lat = parseCoord(body?.activeCoordinates?.lat, -90, 90) ?? 35.011;
    const lon = parseCoord(body?.activeCoordinates?.lon, -180, 180) ?? -117.328;
    const safeHistory = Array.isArray(body?.history)
      ? body.history
          .filter(
            (item) =>
              item &&
              (item.role === 'user' || item.role === 'assistant') &&
              typeof item.content === 'string'
          )
          .slice(-10)
          .map((item) => ({
            role: item.role,
            content: item.content,
            audienceMode:
              item.audienceMode === 'engineer' || item.audienceMode === 'beginner'
                ? item.audienceMode
                : undefined,
          }))
      : [];

    try {
      const result = await runTerraGridOrchestrator({
        message,
        history: safeHistory,
        activeCoordinates: { lat, lon },
        audienceMode,
      });
      res.json(result);
    } catch (err) {
      let msg = err instanceof Error ? err.message : 'Gemini orchestration error';
      try {
        const parsed = JSON.parse(msg) as { error?: { message?: string } };
        if (parsed?.error?.message) msg = parsed.error.message;
      } catch {
        // Not JSON
      }
      const status = msg.includes('GEMINI_API_KEY') ? 503 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.get('/api/cache', (_req, res) => {
    res.json(spatialCache.getStats());
  });

  app.delete('/api/cache', cacheDeleteLimiter, (req, res) => {
    const adminKey = process.env.ADMIN_API_KEY;
    if (adminKey) {
      const providedHeader = req.get('x-admin-key') || '';
      const bearer = req.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
      if (providedHeader !== adminKey && bearer !== adminKey) {
        res.status(401).json({ error: 'Valid ADMIN_API_KEY required to clear the spatial cache.' });
        return;
      }
    }
    const cleared = spatialCache.clear();
    res.json({ cleared, stats: spatialCache.getStats() });
  });

  app.post('/api/connectors/test', connectorTestLimiter, async (req, res) => {
    const body = req.body as { connector?: string; lat?: unknown; lon?: unknown };
    const lat = parseCoord(body?.lat, -90, 90) ?? 35.011;
    const lon = parseCoord(body?.lon, -180, 180) ?? -117.328;
    const started = Date.now();

    try {
      let data: unknown;
      switch (body?.connector) {
        case 'nasa_power':
          data = await fetchNasaPowerSolarWind(lat, lon);
          break;
        case 'nrel':
          data = await fetchNrelResourceData(lat, lon);
          break;
        case 'gem':
          data = await searchGemPowerPlants(lat, lon, 120);
          break;
        case 'substations':
          data = await queryGridSubstations(lat, lon, 100);
          break;
        case 'geocode':
          data = await reverseGeocode(lat, lon);
          break;
        default:
          res.status(400).json({ error: 'Unknown connector identifier.' });
          return;
      }
      res.json({
        connector: body.connector,
        durationMs: Date.now() - started,
        data,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Connector test failed' });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api')) {
      const msg = err instanceof Error ? err.message : 'Internal server error';
      res.status(500).json({ error: msg });
      return;
    }
    next(err);
  });

  return app;
}
