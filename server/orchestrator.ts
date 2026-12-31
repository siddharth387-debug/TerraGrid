import { type Content, type FunctionDeclaration, GoogleGenAI, Type } from '@google/genai';
import {
  fetchNasaPowerSolarWind,
  fetchNrelResourceData,
  geocodeQuery,
  getEnrichedSpatialIntel,
  queryGridSubstations,
  reverseGeocode,
  searchGemPowerPlants,
} from './connectors.ts';
import type {
  AudienceMode,
  Coordinates,
  EnrichedSpatialPayload,
  NasaPowerData,
  NrelResourceData,
  PowerPlant,
  GridSubstation,
  ToolTrace,
} from '../src/types/terragrid.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets to enable AI orchestration.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 15_000,
      retryOptions: { attempts: 1 },
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'geocode_location',
    description:
      'Transform a place name, district, address, city, region, or energy project name into geographic latitude and longitude coordinates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Place name, district, address, or region (e.g., "Tiruvannamalai, India", "Mojave Desert, CA", "Atacama Chile").',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'reverse_geocode_location',
    description:
      'Look up the city, district, state, and country name for a pinned latitude and longitude coordinate on the map.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lat: { type: Type.NUMBER, description: 'Latitude in decimal degrees (-90 to 90).' },
        lon: { type: Type.NUMBER, description: 'Longitude in decimal degrees (-180 to 180).' },
      },
      required: ['lat', 'lon'],
    },
  },
  {
    name: 'fetch_nasa_power_solar_wind',
    description:
      'Fetch NASA POWER Solar & Wind API climatology (Global Horizontal Irradiance kWh/m2/day, clear-sky GHI, 50m and 10m wind speeds in m/s, and ambient temperature) for given coordinates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lat: { type: Type.NUMBER, description: 'Latitude in decimal degrees (-90 to 90).' },
        lon: { type: Type.NUMBER, description: 'Longitude in decimal degrees (-180 to 180).' },
      },
      required: ['lat', 'lon'],
    },
  },
  {
    name: 'fetch_nrel_resource_assessment',
    description:
      'Retrieve NREL Resource Data for solar PV capacity factor (%), wind capacity factor (%), annual yield (MWh/MW), resource class, optimal tilt angle, and LCOE estimates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lat: { type: Type.NUMBER, description: 'Latitude in decimal degrees (-90 to 90).' },
        lon: { type: Type.NUMBER, description: 'Longitude in decimal degrees (-180 to 180).' },
      },
      required: ['lat', 'lon'],
    },
  },
  {
    name: 'search_gem_power_plants',
    description:
      'Search the Global Energy Monitor Plant DB for operating, under-construction, and announced power plants within a radius of coordinates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lat: { type: Type.NUMBER, description: 'Latitude in decimal degrees.' },
        lon: { type: Type.NUMBER, description: 'Longitude in decimal degrees.' },
        radiusKm: {
          type: Type.NUMBER,
          description: 'Search radius in kilometers (default 120, max 350).',
        },
        fuelType: {
          type: Type.STRING,
          description: 'Optional fuel filter: Solar, Wind, Hydro, Natural Gas, Nuclear, Coal, Storage, or all.',
        },
      },
      required: ['lat', 'lon'],
    },
  },
  {
    name: 'query_grid_substations',
    description:
      'Query the Grid Substation Registry for transmission and generation step-up substations, voltage ratings (kV), operators, and distance from coordinates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        lat: { type: Type.NUMBER, description: 'Latitude in decimal degrees.' },
        lon: { type: Type.NUMBER, description: 'Longitude in decimal degrees.' },
        radiusKm: {
          type: Type.NUMBER,
          description: 'Search radius in kilometers (default 100, max 350).',
        },
        minVoltageKv: {
          type: Type.NUMBER,
          description: 'Optional minimum substation voltage in kV (e.g., 115, 230, 345, 500).',
        },
      },
      required: ['lat', 'lon'],
    },
  },
];

export interface ChatTurnInput {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string; audienceMode?: AudienceMode }>;
  activeCoordinates: Coordinates;
  audienceMode?: AudienceMode;
}

export interface ChatTurnResult {
  reply: string;
  toolTraces: ToolTrace[];
  spatialPayload?: EnrichedSpatialPayload;
}

function clampLat(v: unknown, fallback: number): number {
  const n = Number(v);
  if (Number.isNaN(n)) return fallback;
  return Math.max(-90, Math.min(90, n));
}

function clampLon(v: unknown, fallback: number): number {
  const n = Number(v);
  if (Number.isNaN(n)) return fallback;
  return Math.max(-180, Math.min(180, n));
}

function getModelFallbackChain(): string[] {
  return Array.from(
    new Set(
      [
        process.env.GEMINI_MODEL?.trim(),
        'gemini-4-hydrogen',
        'gemini-3.5-flash-lite',
        'gemini-3.8-flash',
        'gemini-4-argon',
      ].filter((m): m is string => Boolean(m))
    )
  );
}

function formatGeminiErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Gemini orchestration error');
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; code?: number; status?: string } };
    if (parsed?.error?.message) {
      return parsed.error.message;
    }
  } catch {
    // Not raw JSON
  }
  return raw;
}

function isModelUnavailableError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('404') ||
    msg.includes('not_found') ||
    msg.includes('no longer available') ||
    msg.includes('deprecated')
  );
}

function isTransientOrModelError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    isModelUnavailableError(err) ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('resource_exhausted') ||
    msg.includes('overloaded') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('etimedout') ||
    msg.includes('deadline') ||
    msg.includes('abort') ||
    msg.includes('fetch failed')
  );
}

const MODEL_COOLDOWN_MS = 5 * 60 * 1000;
const modelCooldownUntil = new Map<string, number>();

export function resetModelCooldowns(): void {
  modelCooldownUntil.clear();
}

export function getOrderedModelFallbackChain(now = Date.now()): string[] {
  const base = getModelFallbackChain();
  const healthy: string[] = [];
  const cooledDown: Array<{ model: string; until: number }> = [];

  for (const model of base) {
    const until = modelCooldownUntil.get(model) ?? 0;
    if (until <= now) {
      if (until > 0) modelCooldownUntil.delete(model);
      healthy.push(model);
    } else {
      cooledDown.push({ model, until });
    }
  }

  // Keep every fallback model in the chain; cooled-down models move to the end rather than being removed
  cooledDown.sort((a, b) => a.until - b.until);
  return [...healthy, ...cooledDown.map((entry) => entry.model)];
}

async function generateWithModelFallback(
  ai: GeminiModelsClient,
  contents: Content[],
  systemInstruction: string
) {
  const models = getOrderedModelFallbackChain();
  const errors: string[] = [];
  let lastError: unknown;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
        },
      });
      modelCooldownUntil.delete(model);
      return response;
    } catch (err) {
      lastError = err;
      const msg = formatGeminiErrorMessage(err);
      errors.push(`${model}: ${msg}`);

      if (!isTransientOrModelError(err)) {
        throw err;
      }

      modelCooldownUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);

      if (i < models.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  }

  console.warn('[TerraGrid Orchestrator] All Gemini models failed:', errors.join(' | '));
  throw lastError instanceof Error ? lastError : new Error(formatGeminiErrorMessage(lastError));
}

function isGreetingOrAssistantQuestion(message: string): boolean {
  const lower = message.trim().toLowerCase().replace(/[!?.,]+$/g, '');
  if (!lower) return false;
  if (
    /^(hi|hii+|hello|hey|heya|hola|namaste|good morning|good afternoon|good evening|howdy|yo|sup|thanks|thank you|bye|goodbye|ok|okay|nice|cool)$/.test(
      lower
    )
  ) {
    return true;
  }
  return /\b(who are you|what are you|what can you do|how can you help|about yourself|what is terragrid|how do i use|how does this (?:map|app|site|website) work|what do the (?:colors|dots|circles|lines|markers) mean|help me)\b/.test(
    lower
  );
}

function extractCandidatePlaceName(message: string): string | null {
  const trimmed = message.trim();
  if (!trimmed || isGreetingOrAssistantQuestion(trimmed)) return null;

  // Direct place name or "lat, lon"
  if (trimmed.length <= 60 && !trimmed.includes('?') && trimmed.split(/\s+/).length <= 5) {
    const lower = trimmed.toLowerCase();
    const genericWords = [
      'evaluate',
      'analyze',
      'check',
      'status',
      'plants',
      'substations',
      'solar',
      'wind',
      'here',
      'this site',
      'this district',
      'this map',
      'help',
    ];
    if (!genericWords.some((w) => lower === w)) {
      return trimmed;
    }
  }

  const patternMatch = trimmed.match(/\b(?:at|in|near|for|geocode|compare)\s+([a-zA-Z0-9][a-zA-Z0-9\s,.-]{1,45})/i);
  if (patternMatch?.[1]) {
    const cleaned = patternMatch[1]
      .replace(/[?.!]+$/, '')
      .replace(/\s+\b(?:please|now|today|site|area|region)\b$/i, '')
      .trim();
    if (cleaned.length >= 2) {
      return cleaned;
    }
  }
  return null;
}

function compactNasaForLlm(data: NasaPowerData) {
  const peakSolar = data.monthly.reduce(
    (best, m) => (m.ghiKwhM2Day > best.ghiKwhM2Day ? m : best),
    data.monthly[0]
  );
  const peakWind = data.monthly.reduce(
    (best, m) => (m.windSpeed50m > best.windSpeed50m ? m : best),
    data.monthly[0]
  );
  const lowestTemp = data.monthly.reduce((best, m) => (m.tempC < best.tempC ? m : best), data.monthly[0]);
  const highestTemp = data.monthly.reduce((best, m) => (m.tempC > best.tempC ? m : best), data.monthly[0]);

  return {
    lat: data.lat,
    lon: data.lon,
    annualGhiKwhM2Day: data.annualGhiKwhM2Day,
    annualClearSkyKwhM2Day: data.annualClearSkyKwhM2Day,
    annualWindSpeed50m: data.annualWindSpeed50m,
    annualWindSpeed10m: data.annualWindSpeed10m,
    annualTempC: data.annualTempC,
    peakGhiMonth: peakSolar ? { month: peakSolar.month, ghiKwhM2Day: peakSolar.ghiKwhM2Day } : undefined,
    peakWindMonth: peakWind ? { month: peakWind.month, windSpeed50m: peakWind.windSpeed50m } : undefined,
    tempRangeC:
      lowestTemp && highestTemp
        ? { minMonth: lowestTemp.month, minC: lowestTemp.tempC, maxMonth: highestTemp.month, maxC: highestTemp.tempC }
        : undefined,
    source: data.source,
    dataQuality: data.dataQuality,
    cached: data.cached,
  };
}

function compactPlantsForLlm(plants: PowerPlant[]) {
  return {
    count: plants.length,
    shown: Math.min(plants.length, 8),
    plants: plants.slice(0, 8),
  };
}

function compactSubstationsForLlm(substations: GridSubstation[]) {
  return {
    count: substations.length,
    shown: Math.min(substations.length, 8),
    substations: substations.slice(0, 8),
  };
}

function shouldPreEnrichQuery(message: string): { preEnrich: boolean; placeCandidate: string | null } {
  const trimmed = message.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || isGreetingOrAssistantQuestion(trimmed)) {
    return { preEnrich: false, placeCandidate: null };
  }

  // Leave multi-site comparisons and custom distance/voltage/capacity filters on the full interactive tool loop
  if (/\b(compare|versus|vs\.?|difference between)\b/i.test(lower)) {
    return { preEnrich: false, placeCandidate: null };
  }
  if (/\b\d+\s*(?:km|kilometers?|kv|kilovolts?|mw)\b/i.test(lower)) {
    return { preEnrich: false, placeCandidate: null };
  }

  // Leave simple "which district/where am I" identity lookups lightweight
  if (
    /^\s*(?:which|what)\s+(?:district|city|town|state|country|region|county|place|location|coordinates?)\b/i.test(
      lower
    ) ||
    /^\s*where\s+(?:am\s+i|is\s+this)\b/i.test(lower)
  ) {
    return { preEnrich: false, placeCandidate: null };
  }

  const placeCandidate = extractCandidatePlaceName(trimmed);
  if (placeCandidate) {
    return { preEnrich: true, placeCandidate };
  }

  const isPureConceptualQuestion =
    /\b(what is|what does|what do|explain|define|meaning of|difference between)\b/i.test(lower) &&
    !/\b(here|this site|this location|this area|this district|pinned|nearby|around|coordinates?|lat|lon)\b/i.test(
      lower
    );
  if (isPureConceptualQuestion) {
    return { preEnrich: false, placeCandidate: null };
  }

  const asksForSiteTelemetry =
    /\b(solar|wind|irradiance|ghi|lcoe|capacity factor|yield|plant|substation|grid|interconnection|evaluate|assess|analyze|check|suitable|suitability|potential|status|report|tell me about this)\b/i.test(
      lower
    ) ||
    /\b(here|this site|this location|this area|this district|pinned)\b/i.test(lower);

  return { preEnrich: asksForSiteTelemetry, placeCandidate: null };
}

export function sanitizeLlmFormatting(text: string): string {
  return text
    .replace(/\$((?:\\\$|[^$\n])+?)\$/g, (_match, inner: string) => {
      return inner
        .replace(/\\text\{([^}]*)\}/g, '$1')
        .replace(/\^\{\\circ\}|\^\\circ|\\circ/g, '°')
        .replace(/\^2/g, '²')
        .replace(/\^3/g, '³')
        .replace(/\\\$/g, '$')
        .replace(/\\([%])/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
    })
    .replace(/\r\n/g, '\n');
}

export function formatDeterministicSiteReport(
  payload: EnrichedSpatialPayload,
  audienceMode: AudienceMode = 'beginner'
): string {
  const nearestSub = payload.substations[0];
  const topPlants = payload.powerPlants
    .slice(0, 4)
    .map(
      (p) =>
        `- **${p.name}** (${p.fuelType}) — ${p.capacityMw !== null ? `${p.capacityMw} MW` : 'Unrated'}, ${p.distanceKm} km`
    )
    .join('\n');

  if (audienceMode === 'engineer') {
    const engineerLines = [
      `### Engineering Site Assessment: ${payload.locationLabel || `${payload.coordinates.lat.toFixed(4)}, ${payload.coordinates.lon.toFixed(4)}`}`,
      `*Direct Connector Telemetry (LLM narrative offline)*`,
      '',
      '### 1. Site Telemetry & Resource Classification',
      `- **Coordinates:** ${payload.coordinates.lat.toFixed(6)}, ${payload.coordinates.lon.toFixed(6)} (Search radius: ${payload.radiusKm} km)`,
      payload.nasaPower
        ? `- **NASA POWER (${payload.nasaPower.dataQuality.toUpperCase()}):** GHI **${payload.nasaPower.annualGhiKwhM2Day} kWh/m²/day** (Clear-sky ${payload.nasaPower.annualClearSkyKwhM2Day} kWh/m²/day), WS50M **${payload.nasaPower.annualWindSpeed50m} m/s**, WS10M **${payload.nasaPower.annualWindSpeed10m} m/s**, T2M **${payload.nasaPower.annualTempC}°C**`
        : '- **NASA POWER:** Unavailable',
      payload.nrelResource
        ? `- **Resource Classes:** ${payload.nrelResource.solarResourceClass} | ${payload.nrelResource.windResourceClass} | Classification: **${payload.nrelResource.primaryResource}** (Hybrid Index: ${payload.nrelResource.hybridSuitabilityIndex})`
        : '- **Resource Classes:** Unavailable',
      '',
      '### 2. Yield, Capacity Factor & Economics',
      payload.nrelResource
        ? `- **Solar PV (${payload.nrelResource.dataQuality.toUpperCase()}):** CF **${payload.nrelResource.pvCapacityFactorPct}%**, Specific Yield **${payload.nrelResource.estimatedPvYieldMwhPerMw} MWh/MW**, Optimal Fixed Tilt **${payload.nrelResource.optimalTiltDeg}°**, Est. LCOE **$${payload.nrelResource.estimatedSolarLcoeUsdMwh}/MWh**`
        : '- **Solar PV:** Unavailable',
      payload.nrelResource
        ? `- **Wind (80m extrapolated):** CF **${payload.nrelResource.windCapacityFactorPct}%**, Specific Yield **${payload.nrelResource.estimatedWindYieldMwhPerMw} MWh/MW**, Est. LCOE **$${payload.nrelResource.estimatedWindLcoeUsdMwh}/MWh**`
        : '- **Wind:** Unavailable',
      '',
      '### 3. Grid Interconnection & Generation Assets',
      nearestSub
        ? `- **Nearest Substation:** **${nearestSub.name}** (${nearestSub.substationType}) — **${
            nearestSub.voltageKv !== null ? `${nearestSub.voltageKv} kV` : 'Unrated'
          }**, **${nearestSub.distanceKm} km**, Operator: ${nearestSub.operator}`
        : `- **Nearest Substation:** 0 substations indexed within ${payload.radiusKm} km`,
      `- **Indexed Substations (${payload.radiusKm} km):** ${payload.substations.length}`,
      `- **Indexed Power Plants (${payload.radiusKm} km):** ${payload.powerPlants.length}`,
      topPlants || `- 0 plants indexed within ${payload.radiusKm} km.`,
    ];
    return engineerLines.join('\n');
  }

  const replyLines = [
    `### ${payload.locationLabel || `${payload.coordinates.lat.toFixed(4)}, ${payload.coordinates.lon.toFixed(4)}`}`,
    '*Note: AI narrative synthesis is temporarily unavailable; displaying direct verified telemetry from TerraGrid\'s spatial connectors.*',
  ];

  if (audienceMode === 'beginner' && payload.nrelResource && payload.nasaPower) {
    const resourceTakeaway =
      payload.nrelResource.primaryResource === 'Solar-Dominant'
        ? 'This area receives strong daily sunshine and is best suited for solar panels.'
        : payload.nrelResource.primaryResource === 'Wind-Dominant'
        ? 'This area has steady hub-height winds and is best suited for wind turbines.'
        : payload.nrelResource.primaryResource === 'Hybrid Solar + Wind'
        ? 'This area has strong sunshine and good wind, making a combined solar + wind project promising.'
        : 'This area has modest solar and wind resources compared to top utility hubs.';

    const gridTakeaway = nearestSub
      ? `The nearest electrical grid connection point (substation) is **${nearestSub.distanceKm} km** away (${
          nearestSub.voltageKv !== null ? `${nearestSub.voltageKv} kV` : 'voltage unrated'
        }), which is where generated electricity feeds into regional power lines.`
      : 'No mapped high-voltage substations were found within 120 km, so grid connection may require extra transmission planning.';

    replyLines.push(
      '',
      '### In Plain English (For Beginners)',
      `- **Best Energy Fit:** ${resourceTakeaway}`,
      `- **What the Numbers Mean:** Sunlight averages **${payload.nasaPower.annualGhiKwhM2Day} kWh/m²/day** (solar panels here would run at about **${payload.nrelResource.pvCapacityFactorPct}%** of max rated capacity over a year, since panels only generate during daylight). Wind averages **${payload.nasaPower.annualWindSpeed50m} m/s** (~**${payload.nrelResource.windCapacityFactorPct}%** annual capacity factor).`,
      `- **Grid Connection:** ${gridTakeaway}`
    );
  }

  replyLines.push(
    '',
    '### Solar & Wind Resource Summary',
    payload.nasaPower
      ? `- **NASA POWER (${payload.nasaPower.dataQuality.toUpperCase()}):** Annual GHI **${payload.nasaPower.annualGhiKwhM2Day} kWh/m²/day**, 50m wind **${payload.nasaPower.annualWindSpeed50m} m/s**, ambient temp **${payload.nasaPower.annualTempC}°C**`
      : '- **NASA POWER:** Unavailable',
    payload.nrelResource
      ? `- **NREL Resource Model (${payload.nrelResource.dataQuality.toUpperCase()}):** **${payload.nrelResource.primaryResource}** — Solar PV CF **${payload.nrelResource.pvCapacityFactorPct}%** (${payload.nrelResource.estimatedPvYieldMwhPerMw} MWh/MW, est. $${payload.nrelResource.estimatedSolarLcoeUsdMwh}/MWh), Wind CF **${payload.nrelResource.windCapacityFactorPct}%** (${payload.nrelResource.estimatedWindYieldMwhPerMw} MWh/MW, est. $${payload.nrelResource.estimatedWindLcoeUsdMwh}/MWh)`
      : '- **NREL Resource Model:** Unavailable',
    '',
    '### Grid & Generation Proximity (120 km radius)',
    nearestSub
      ? `- **Nearest Substation:** **${nearestSub.name}** — ${
          nearestSub.voltageKv !== null ? `${nearestSub.voltageKv} kV` : 'Unrated'
        }, **${nearestSub.distanceKm} km** (${nearestSub.operator})`
      : '- **Nearest Substation:** None found within 120 km',
    `- **Nearby Power Plants:** **${payload.powerPlants.length}** identified`,
    topPlants || '- No cataloged or OSM plants found within 120 km.'
  );

  return replyLines.join('\n');
}

async function runDeterministicFallback(
  input: ChatTurnInput,
  reason: string
): Promise<ChatTurnResult> {
  console.warn('[TerraGrid Orchestrator] Using deterministic spatial fallback:', reason);

  if (isGreetingOrAssistantQuestion(input.message)) {
    if (input.audienceMode === 'engineer') {
      return {
        reply: [
          '### TerraGrid Engineering Console',
          `- **Active Pinned Coordinate:** ${input.activeCoordinates.lat.toFixed(6)}, ${input.activeCoordinates.lon.toFixed(6)}`,
          '- **Available Modules:** NASA POWER (GHI, WS50M, WS10M, T2M), NREL PVWatts v8 (CF, MWh/MW, tilt, LCOE), GEM/OSM Plant DB, Grid Substation Registry.',
          '- **Action:** Specify target coordinates, district/hub name, search radius (km), or minimum substation voltage (kV) for technical evaluation.',
        ].join('\n'),
        toolTraces: [],
      };
    }

    const friendlyReply = [
      `Hey there! I'm **TerraGrid AI**, your friendly geospatial energy and grid companion.`,
      '',
      `Right now the map is pinned near **${input.activeCoordinates.lat.toFixed(4)}, ${input.activeCoordinates.lon.toFixed(4)}**. Here is what we can explore together:`,
      '- **Ask about any district or city:** Type a place like *"Tell me about Tiruvannamalai district"* or *"Check solar in Mojave"* and I will move the map there.',
      '- **Explore the map directly:** Click anywhere on the map to pin a spot. **Amber dots** are Solar plants, **Teal dots** are Wind farms, **Olive dots** are Storage, **White-ringed dots** are Substations, and the **dashed circle** shows your search radius (`25 km` to `250 km`).',
      '- **Learn the basics:** Ask me anytime what terms like *GHI*, *capacity factor*, *MW*, or *substations* mean in plain English!',
    ].join('\n');

    return {
      reply: friendlyReply,
      toolTraces: [],
    };
  }

  const traces: ToolTrace[] = [];
  let targetCoords: Coordinates = { ...input.activeCoordinates };

  const placeQuery = extractCandidatePlaceName(input.message);
  if (placeQuery) {
    const geoStart = Date.now();
    try {
      const geo = await geocodeQuery(placeQuery);
      if (geo.results[0]) {
        targetCoords = { lat: geo.results[0].lat, lon: geo.results[0].lon };
        traces.push({
          id: `fallback-geo`,
          toolName: 'geocode_location',
          sourceName: 'Geocoding Service',
          cacheStatus: geo.cached ? 'HIT' : 'MISS',
          durationMs: Date.now() - geoStart,
          summary: `${geo.results[0].name} -> ${targetCoords.lat}, ${targetCoords.lon}`,
          args: { query: placeQuery },
        });
      }
    } catch {
      // Fall back to active pinned coordinates when message isn't a location
    }
  }

  const intelStart = Date.now();
  const payload = await getEnrichedSpatialIntel(targetCoords.lat, targetCoords.lon, 120);
  const elapsed = Date.now() - intelStart;

  if (payload.nasaPower) {
    traces.push({
      id: 'fallback-nasa',
      toolName: 'fetch_nasa_power_solar_wind',
      sourceName: 'NASA POWER Solar & Wind API',
      cacheStatus: payload.nasaPower.cached ? 'HIT' : 'MISS',
      durationMs: elapsed,
      summary: `GHI ${payload.nasaPower.annualGhiKwhM2Day} kWh/m2/d · Wind ${payload.nasaPower.annualWindSpeed50m} m/s`,
      args: { lat: targetCoords.lat, lon: targetCoords.lon },
    });
  }
  if (payload.nrelResource) {
    traces.push({
      id: 'fallback-nrel',
      toolName: 'fetch_nrel_resource_assessment',
      sourceName: 'NREL Resource Data',
      cacheStatus: payload.nrelResource.cached ? 'HIT' : 'MISS',
      durationMs: elapsed,
      summary: `PV CF ${payload.nrelResource.pvCapacityFactorPct}% · Wind CF ${payload.nrelResource.windCapacityFactorPct}%`,
      args: { lat: targetCoords.lat, lon: targetCoords.lon },
    });
  }
  traces.push({
    id: 'fallback-gem',
    toolName: 'search_gem_power_plants',
    sourceName: 'Global Energy Monitor Plant DB',
    cacheStatus: 'MISS',
    durationMs: elapsed,
    summary: `${payload.powerPlants.length} plants within ${payload.radiusKm} km`,
    args: { lat: targetCoords.lat, lon: targetCoords.lon, radiusKm: payload.radiusKm },
  });
  traces.push({
    id: 'fallback-subs',
    toolName: 'query_grid_substations',
    sourceName: 'Grid Substation Registry',
    cacheStatus: 'MISS',
    durationMs: elapsed,
    summary: payload.substations[0]
      ? `${payload.substations.length} substations · Nearest ${
          payload.substations[0].voltageKv !== null ? `${payload.substations[0].voltageKv}kV` : 'Unrated'
        } (${payload.substations[0].distanceKm} km)`
      : 'No substations found in radius',
    args: { lat: targetCoords.lat, lon: targetCoords.lon, radiusKm: payload.radiusKm },
  });

  return {
    reply: formatDeterministicSiteReport(payload, input.audienceMode ?? 'beginner'),
    toolTraces: traces,
    spatialPayload: payload,
  };
}

export interface GeminiModelsClient {
  models: Pick<GoogleGenAI['models'], 'generateContent'>;
}

export async function runTerraGridOrchestrator(
  input: ChatTurnInput,
  aiClient?: GeminiModelsClient
): Promise<ChatTurnResult> {
  const ai = aiClient ?? getGeminiClient();
  const audienceMode: AudienceMode = input.audienceMode === 'engineer' ? 'engineer' : 'beginner';

  const systemInstruction =
    audienceMode === 'engineer'
      ? [
          'You are TerraGrid AI in STRICT ENGINEERING MODE, a technical solar, wind, and electric-grid interconnection analysis system for utility planners and renewable energy engineers.',
          'You orchestrate external spatial tools via function calling: Geocoding Service (geocode_location and reverse_geocode_location), NASA POWER Solar & Wind API, NREL Resource Data, Global Energy Monitor Plant DB, and Grid Substation Registry.',
          `Active pinned map coordinate: lat=${input.activeCoordinates.lat.toFixed(6)}, lon=${input.activeCoordinates.lon.toFixed(6)}.`,
          'TONE & FORMAT MANDATE: Write strictly as an engineering technical brief. Zero greetings, zero casual chat filler, zero everyday analogies, zero "In Plain English" sections, and do NOT explain basic terms (MW, kV, GHI, capacity factor, LCOE, substation)—even if earlier messages in conversation history were casual or beginner-style.',
          'If the user greets you or asks about capabilities, respond with a concise 3-bullet engineering console status (active coordinates, available connectors/metrics, and expected technical inputs).',
          'For site, district, or interconnection queries, resolve coordinates via geocode_location or reverse_geocode_location, execute the relevant resource and grid tools, and structure the output under these exact headings: "### Site Telemetry & Resource Classification", "### Yield, Capacity Factor & Economics", "### Generation & Transmission Interconnection", and "### Engineering Constraints & Provenance".',
          'Include exact quantitative values and units (kWh/m²/day, m/s, °C, MW, kV, km, %, $/MWh, °) with source and dataQuality ("live" vs "modeled"). Report null capacityMw or voltageKv as "Unrated". Never invent unverified local 11kV/33kV lines when 0 substations are returned.',
          'FORMATTING RULE: Never use LaTeX or KaTeX math syntax ($...$, $$...$$, \\text{}, ^\\circ, \\$). Always write plain Unicode units directly (e.g., "5.41 kWh/m²/day", "27.85°C", "24.7%", "$39.9/MWh", "10°"). Do not use horizontal rules (---).',
        ].join(' ')
      : [
          'You are TerraGrid AI, a friendly, helpful geospatial renewable energy and electric grid assistant.',
          'You orchestrate real external spatial tools via function calling: Geocoding Service (geocode_location and reverse_geocode_location), NASA POWER Solar & Wind API, NREL Resource Data, Global Energy Monitor Plant DB, and Grid Substation Registry.',
          `The user's current pinned map coordinate is lat=${input.activeCoordinates.lat.toFixed(6)}, lon=${input.activeCoordinates.lon.toFixed(6)}.`,
          'GREETINGS & SELF QUESTIONS: If the user says hi, greets you, thanks you, or asks about you (who you are, what TerraGrid AI does, or how to use the app), respond warmly and conversationally like a friendly teammate without calling unnecessary external tools. Mention you can look up any district, check solar/wind potential, inspect nearby power plants and substations, or explain the map.',
          'MAP & DISTRICT QUESTIONS: If the user asks about the map visuals, explain clearly that Amber dots = Solar plants, Teal dots = Wind farms, Olive dots = Storage, White-ringed dots = Substations, the dashed circle = the selected search radius (25-250 km), and dashed lines connect to the 3 nearest substations. If they ask about the currently pinned district/place (e.g., "where am I?", "tell me about this district"), call reverse_geocode_location (or geocode_location if they name a district) along with the relevant data tools to give a helpful overview of that district and its clean-energy profile.',
          'If the user asks a general conceptual question (e.g., what solar irradiance, wind power, capacity factor, LCOE, or a substation is), answer warmly using simple everyday analogies without unnecessary location tool calls unless they also ask about a site.',
          'Whenever the user asks about a named location, call geocode_location first to resolve its coordinates.',
          'Whenever evaluating energy potential, site viability, generation assets, or transmission interconnection, call the relevant data tools (NASA POWER, NREL, GEM Plant DB, Grid Substation Registry) before answering.',
          'Ground every quantitative claim strictly in the tool outputs you receive. Include exact units (kWh/m²/day, m/s, MW, kV, km, %, $/MWh) and cite which external source provided each figure. If 0 plants or 0 substations are returned, report that honestly without inventing local 11kV/33kV lines or assumed assets.',
          'Clearly distinguish live API telemetry (dataQuality="live") from modeled estimates (dataQuality="modeled") and report null/unrated capacityMw or voltageKv as "Unrated/Not specified" rather than guessing.',
          'FORMATTING RULE: Never use LaTeX or KaTeX math syntax ($...$, $$...$$, \\text{}, ^\\circ, \\$). Always write plain Unicode units directly (for example: "5.41 kWh/m²/day", "27.85°C", "24.7%", "$39.9/MWh", "10°"). Do not use horizontal rules (---).',
          'Audience mode is BEGINNER-FRIENDLY: Be warm, welcoming, and easy to follow. Start with a friendly 1-2 sentence takeaway, preserve all exact tool-grounded technical numbers, units, and source citations, AND include a short "### In Plain English" section that translates jargon (such as GHI sunlight strength, why solar/wind capacity factors are below 100%, what MW/kV mean, and what a substation does) into intuitive, everyday language.',
          'Format responses clearly with short headings (### Heading) or concise bullet points.',
        ].join(' ');

  const isOppositeModeAssistantMessage = (
    content: string,
    msgMode: AudienceMode | undefined
  ): boolean => {
    if (msgMode && msgMode !== audienceMode) return true;
    const trimmed = content.trim();
    if (audienceMode === 'engineer') {
      return (
        /###\s*In Plain English/i.test(trimmed) ||
        /^(?:Hey there|Hi there|Hello|Sure!|Great question|Think of)/i.test(trimmed)
      );
    }
    return (
      /###\s*(?:Engineering Site Assessment|Site Telemetry & Resource Classification|Yield, Capacity Factor & Economics|TerraGrid Engineering Console)/i.test(
        trimmed
      ) && !/###\s*In Plain English/i.test(trimmed)
    );
  };

  const historyToInclude = input.history
    .slice(audienceMode === 'engineer' ? -4 : -6)
    .map((h) => {
      if (h.role === 'assistant' && isOppositeModeAssistantMessage(h.content, h.audienceMode)) {
        return {
          role: h.role,
          content: `[Earlier response answered under a different audience mode; strictly follow ${audienceMode.toUpperCase()} mode now.]`,
        };
      }
      return h;
    });

  const contents: Content[] = [];
  for (const h of historyToInclude) {
    if (!h.content) continue;
    contents.push({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.content }],
    });
  }
  const modePromptPrefix =
    audienceMode === 'engineer'
      ? '[MODE: STRICT ENGINEERING BRIEF — No casual greetings, no analogies, no "In Plain English" section. Output strictly the 4 structured engineering headings and quantitative telemetry.]\n'
      : '[MODE: BEGINNER-FRIENDLY (SIMPLE + TECHNICAL) — Start with a friendly 1-2 sentence takeaway, preserve exact metrics and source citations, and ALWAYS end with a "### In Plain English" section explaining terms simply.]\n';

  const toolTraces: ToolTrace[] = [];
  let targetCoords: Coordinates = { ...input.activeCoordinates };
  let resolvedLocationLabel: string | undefined;
  let nasaPower: NasaPowerData | undefined;
  let nrelResource: NrelResourceData | undefined;
  let powerPlants: PowerPlant[] = [];
  let substations: GridSubstation[] = [];
  let effectiveRadiusKm = 120;
  let cacheHits = 0;
  let cacheMisses = 0;
  let usedTools = false;

  const preEnrichDecision = shouldPreEnrichQuery(input.message);
  let preloadedTelemetryPrompt = '';

  if (preEnrichDecision.preEnrich) {
    if (preEnrichDecision.placeCandidate) {
      const geoStart = Date.now();
      const geo = await geocodeQuery(preEnrichDecision.placeCandidate);
      if (geo.cached) cacheHits += 1;
      else cacheMisses += 1;
      if (geo.results[0]) {
        targetCoords = { lat: geo.results[0].lat, lon: geo.results[0].lon };
        resolvedLocationLabel = geo.results[0].displayName;
        toolTraces.push({
          id: `pre-geo-${Date.now()}`,
          toolName: 'geocode_location',
          sourceName: 'Geocoding Service',
          cacheStatus: geo.cached ? 'HIT' : 'MISS',
          durationMs: Date.now() - geoStart,
          summary: `${geo.results[0].name} -> ${targetCoords.lat}, ${targetCoords.lon}`,
          args: { query: preEnrichDecision.placeCandidate },
        });
      }
    }

    const enrichStart = Date.now();
    const enriched = await getEnrichedSpatialIntel(targetCoords.lat, targetCoords.lon, effectiveRadiusKm);
    const enrichMs = Date.now() - enrichStart;
    usedTools = true;
    targetCoords = enriched.coordinates;
    resolvedLocationLabel = enriched.locationLabel || resolvedLocationLabel;
    nasaPower = enriched.nasaPower;
    nrelResource = enriched.nrelResource;
    powerPlants = enriched.powerPlants;
    substations = enriched.substations;
    cacheHits += enriched.cacheSummary?.hits ?? 0;
    cacheMisses += enriched.cacheSummary?.misses ?? 0;

    if (nasaPower) {
      toolTraces.push({
        id: `pre-nasa-${Date.now()}`,
        toolName: 'fetch_nasa_power_solar_wind',
        sourceName: 'NASA POWER Solar & Wind API',
        cacheStatus: nasaPower.cached ? 'HIT' : 'MISS',
        durationMs: nasaPower.cached ? 1 : enrichMs,
        summary: `GHI ${nasaPower.annualGhiKwhM2Day} kWh/m2/d · Wind ${nasaPower.annualWindSpeed50m} m/s`,
        args: { lat: targetCoords.lat, lon: targetCoords.lon },
      });
    }
    if (nrelResource) {
      toolTraces.push({
        id: `pre-nrel-${Date.now()}`,
        toolName: 'fetch_nrel_resource_assessment',
        sourceName: 'NREL Resource Data',
        cacheStatus: nrelResource.cached ? 'HIT' : 'MISS',
        durationMs: nrelResource.cached ? 1 : enrichMs,
        summary: `PV CF ${nrelResource.pvCapacityFactorPct}% · Wind CF ${nrelResource.windCapacityFactorPct}%`,
        args: { lat: targetCoords.lat, lon: targetCoords.lon },
      });
    }
    toolTraces.push({
      id: `pre-gem-${Date.now()}`,
      toolName: 'search_gem_power_plants',
      sourceName: 'Global Energy Monitor Plant DB',
      cacheStatus: (enriched.cacheSummary?.hits ?? 0) > 0 ? 'HIT' : 'MISS',
      durationMs: enrichMs,
      summary: `${powerPlants.length} plants within ${effectiveRadiusKm} km`,
      args: { lat: targetCoords.lat, lon: targetCoords.lon, radiusKm: effectiveRadiusKm },
    });
    const nearestSub = substations[0];
    toolTraces.push({
      id: `pre-sub-${Date.now()}`,
      toolName: 'query_grid_substations',
      sourceName: 'Grid Substation Registry',
      cacheStatus: (enriched.cacheSummary?.hits ?? 0) > 0 ? 'HIT' : 'MISS',
      durationMs: enrichMs,
      summary: nearestSub
        ? `${substations.length} substations · Nearest ${
            nearestSub.voltageKv !== null ? `${nearestSub.voltageKv}kV` : 'Unrated'
          } (${nearestSub.distanceKm} km)`
        : 'No substations found in radius',
      args: { lat: targetCoords.lat, lon: targetCoords.lon, radiusKm: effectiveRadiusKm },
    });

    const compactTelemetry = {
      locationLabel: resolvedLocationLabel,
      coordinates: targetCoords,
      radiusKm: effectiveRadiusKm,
      nasaPower: nasaPower ? compactNasaForLlm(nasaPower) : undefined,
      nrelResource,
      powerPlants: compactPlantsForLlm(powerPlants),
      substations: compactSubstationsForLlm(substations),
    };
    const modeEndingReminder =
      audienceMode === 'engineer'
        ? '\n[Format Check: STRICT ENGINEERING BRIEF ONLY — zero greetings, zero analogies, zero "In Plain English".]'
        : '\n[Format Check: BEGINNER-FRIENDLY — warm 1-2 sentence takeaway + exact numbers + mandatory "### In Plain English" section.]';
    preloadedTelemetryPrompt = `\n\n[PRELOADED VERIFIED SITE TELEMETRY — All connectors have already executed for this target location. Answer directly from this verified data in one turn unless the user requested another location or custom filter.]\n${JSON.stringify(
      compactTelemetry
    )}${modeEndingReminder}`;
  }

  contents.push({
    role: 'user',
    parts: [{ text: `${modePromptPrefix}${input.message}${preloadedTelemetryPrompt}` }],
  });

  for (let step = 0; step < 5; step++) {
    let response;
    try {
      response = await generateWithModelFallback(ai, contents, systemInstruction);
    } catch (err) {
      if (isTransientOrModelError(err)) {
        return await runDeterministicFallback(input, formatGeminiErrorMessage(err));
      }
      throw new Error(formatGeminiErrorMessage(err));
    }

    const candidateContent = response.candidates?.[0]?.content;
    const functionCalls = response.functionCalls;

    if (!functionCalls || functionCalls.length === 0) {
      const replyText = sanitizeLlmFormatting((response.text || '').trim());
      if (!replyText) {
        throw new Error('Gemini returned an empty response.');
      }

      let spatialPayload: EnrichedSpatialPayload | undefined;
      if (usedTools) {
        // Ensure full spatial payload coherence for the map HUD if partial tools were called
        if (!resolvedLocationLabel) {
          const rev = await reverseGeocode(targetCoords.lat, targetCoords.lon);
          resolvedLocationLabel = rev.result.displayName;
        }
        spatialPayload = {
          coordinates: targetCoords,
          locationLabel: resolvedLocationLabel,
          radiusKm: effectiveRadiusKm,
          nasaPower,
          nrelResource,
          powerPlants,
          substations,
          cacheSummary: { hits: cacheHits, misses: cacheMisses },
        };
      }

      return {
        reply: replyText,
        toolTraces,
        spatialPayload,
      };
    }

    if (candidateContent) {
      contents.push(candidateContent);
    }

    usedTools = true;

    const functionResponses = await Promise.all(
      functionCalls.map(async (call, idx) => {
        const started = Date.now();
        const args = (call.args || {}) as Record<string, unknown>;
        let resultObj: unknown;
        let sourceName = 'External Connector';
        let cacheStatus: 'HIT' | 'MISS' | 'BYPASS' = 'MISS';
        let summary = '';

        try {
          switch (call.name) {
            case 'geocode_location': {
              sourceName = 'Geocoding Service';
              const q = String(args.query || '');
              const geo = await geocodeQuery(q);
              cacheStatus = geo.cached ? 'HIT' : 'MISS';
              if (geo.cached) cacheHits += 1;
              else cacheMisses += 1;
              if (geo.results[0]) {
                targetCoords = { lat: geo.results[0].lat, lon: geo.results[0].lon };
                resolvedLocationLabel = geo.results[0].displayName;
                summary = `${geo.results[0].name} -> ${targetCoords.lat}, ${targetCoords.lon}`;
              } else {
                summary = `No match for ${q}`;
              }
              resultObj = { results: geo.results };
              break;
            }

            case 'reverse_geocode_location': {
              sourceName = 'Geocoding Service';
              const lat = clampLat(args.lat, targetCoords.lat);
              const lon = clampLon(args.lon, targetCoords.lon);
              targetCoords = { lat, lon };
              const rev = await reverseGeocode(lat, lon);
              cacheStatus = rev.cached ? 'HIT' : 'MISS';
              if (rev.cached) cacheHits += 1;
              else cacheMisses += 1;
              resolvedLocationLabel = rev.result.displayName;
              summary = `${rev.result.name} (${rev.result.region || rev.result.country || 'Sector'})`;
              resultObj = rev.result;
              break;
            }

            case 'fetch_nasa_power_solar_wind': {
              sourceName = 'NASA POWER Solar & Wind API';
              const lat = clampLat(args.lat, targetCoords.lat);
              const lon = clampLon(args.lon, targetCoords.lon);
              targetCoords = { lat, lon };
              const data = await fetchNasaPowerSolarWind(lat, lon);
              nasaPower = data;
              cacheStatus = data.cached ? 'HIT' : 'MISS';
              if (data.cached) cacheHits += 1;
              else cacheMisses += 1;
              summary = `GHI ${data.annualGhiKwhM2Day} kWh/m2/d · Wind ${data.annualWindSpeed50m} m/s`;
              resultObj = compactNasaForLlm(data);
              break;
            }

            case 'fetch_nrel_resource_assessment': {
              sourceName = 'NREL Resource Data';
              const lat = clampLat(args.lat, targetCoords.lat);
              const lon = clampLon(args.lon, targetCoords.lon);
              targetCoords = { lat, lon };
              const data = await fetchNrelResourceData(lat, lon, nasaPower);
              nrelResource = data;
              cacheStatus = data.cached ? 'HIT' : 'MISS';
              if (data.cached) cacheHits += 1;
              else cacheMisses += 1;
              summary = `PV CF ${data.pvCapacityFactorPct}% · Wind CF ${data.windCapacityFactorPct}%`;
              resultObj = data;
              break;
            }

            case 'search_gem_power_plants': {
              sourceName = 'Global Energy Monitor Plant DB';
              const lat = clampLat(args.lat, targetCoords.lat);
              const lon = clampLon(args.lon, targetCoords.lon);
              const radiusKm = Math.min(350, Math.max(10, Number(args.radiusKm) || 120));
              const fuelType = typeof args.fuelType === 'string' ? args.fuelType : undefined;
              targetCoords = { lat, lon };
              effectiveRadiusKm = Math.max(effectiveRadiusKm, radiusKm);
              const res = await searchGemPowerPlants(lat, lon, radiusKm, fuelType);
              powerPlants = res.plants;
              cacheStatus = res.cached ? 'HIT' : 'MISS';
              if (res.cached) cacheHits += 1;
              else cacheMisses += 1;
              summary = `${res.plants.length} plants within ${radiusKm} km`;
              resultObj = compactPlantsForLlm(res.plants);
              break;
            }

            case 'query_grid_substations': {
              sourceName = 'Grid Substation Registry';
              const lat = clampLat(args.lat, targetCoords.lat);
              const lon = clampLon(args.lon, targetCoords.lon);
              const radiusKm = Math.min(350, Math.max(10, Number(args.radiusKm) || 100));
              const minKv = Number(args.minVoltageKv) || 0;
              targetCoords = { lat, lon };
              effectiveRadiusKm = Math.max(effectiveRadiusKm, radiusKm);
              const res = await queryGridSubstations(lat, lon, radiusKm, minKv);
              substations = res.substations;
              cacheStatus = res.cached ? 'HIT' : 'MISS';
              if (res.cached) cacheHits += 1;
              else cacheMisses += 1;
              const nearest = res.substations[0];
              summary = nearest
                ? `${res.substations.length} substations · Nearest ${
                    nearest.voltageKv !== null ? `${nearest.voltageKv}kV` : 'Unrated'
                  } (${nearest.distanceKm} km)`
                : 'No substations found in radius';
              resultObj = compactSubstationsForLlm(res.substations);
              break;
            }

            default:
              resultObj = { error: `Unknown tool: ${call.name}` };
              cacheStatus = 'BYPASS';
              summary = 'Unsupported tool';
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Tool execution error';
          resultObj = { error: msg };
          cacheStatus = 'BYPASS';
          summary = msg;
        }

        toolTraces.push({
          id: `${step}-${idx}-${call.name ?? 'unknown'}`,
          toolName: call.name ?? 'unknown_tool',
          sourceName,
          cacheStatus,
          durationMs: Date.now() - started,
          summary,
          args,
        });

        return {
          functionResponse: {
            id: call.id,
            name: call.name ?? 'unknown_tool',
            response: { result: resultObj },
          },
        };
      })
    );

    contents.push({
      role: 'user',
      parts: functionResponses,
    });
  }

  throw new Error('Orchestrator exceeded maximum tool-calling steps.');
}
