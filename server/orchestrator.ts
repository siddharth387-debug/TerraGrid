import { type Content, type FunctionDeclaration, GoogleGenAI, Type } from '@google/genai';
import {
  fetchNasaPowerSolarWind,
  fetchNrelResourceData,
  geocodeQuery,
  queryGridSubstations,
  reverseGeocode,
  searchGemPowerPlants,
} from './connectors.ts';
import type {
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
      'Transform a place name, address, city, region, or energy project name into geographic latitude and longitude coordinates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Place name, address, or region (e.g., "Mojave Desert, CA", "Hornsea UK", "Atacama Chile").',
        },
      },
      required: ['query'],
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
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  activeCoordinates: Coordinates;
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

export async function runTerraGridOrchestrator(input: ChatTurnInput): Promise<ChatTurnResult> {
  const ai = getGeminiClient();

  const systemInstruction = [
    'You are TerraGrid AI, a geospatial renewable energy and electric grid engineering assistant.',
    'You orchestrate real external spatial tools via function calling: Geocoding Service, NASA POWER Solar & Wind API, NREL Resource Data, Global Energy Monitor Plant DB, and Grid Substation Registry.',
    `The user's current pinned map coordinate is lat=${input.activeCoordinates.lat.toFixed(6)}, lon=${input.activeCoordinates.lon.toFixed(6)}.`,
    'Whenever the user asks about a named location, call geocode_location first to resolve its coordinates.',
    'Whenever evaluating energy potential, site viability, generation assets, or transmission interconnection, call the relevant data tools (NASA POWER, NREL, GEM Plant DB, Grid Substation Registry) before answering.',
    'Ground every quantitative claim strictly in the tool outputs you receive. Include exact units (kWh/m2/day, m/s, MW, kV, km, %, $/MWh) and cite which external source provided each figure.',
    'Clearly distinguish live API telemetry (dataQuality="live") from modeled estimates (dataQuality="modeled") and report null/unrated capacityMw or voltageKv as "Unrated/Not specified" rather than guessing.',
    'Format responses clearly with short headings or concise bullet points so grid planners can act quickly.',
  ].join(' ');

  const contents: Content[] = [];
  for (const h of input.history.slice(-8)) {
    contents.push({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.content }],
    });
  }
  contents.push({
    role: 'user',
    parts: [{ text: input.message }],
  });

  const toolTraces: ToolTrace[] = [];
  let targetCoords: Coordinates = { ...input.activeCoordinates };
  let resolvedLocationLabel: string | undefined;
  let nasaPower: NasaPowerData | undefined;
  let nrelResource: NrelResourceData | undefined;
  let powerPlants: PowerPlant[] = [];
  let substations: GridSubstation[] = [];
  let cacheHits = 0;
  let cacheMisses = 0;
  let usedTools = false;

  for (let step = 0; step < 5; step++) {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
      },
    });

    const candidateContent = response.candidates?.[0]?.content;
    const functionCalls = response.functionCalls;

    if (!functionCalls || functionCalls.length === 0) {
      const replyText = (response.text || '').trim();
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
          radiusKm: 120,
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
              resultObj = data;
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
              const radiusKm = Number(args.radiusKm) || 120;
              const fuelType = typeof args.fuelType === 'string' ? args.fuelType : undefined;
              targetCoords = { lat, lon };
              const res = await searchGemPowerPlants(lat, lon, radiusKm, fuelType);
              powerPlants = res.plants;
              cacheStatus = res.cached ? 'HIT' : 'MISS';
              if (res.cached) cacheHits += 1;
              else cacheMisses += 1;
              summary = `${res.plants.length} plants within ${radiusKm} km`;
              resultObj = { count: res.plants.length, plants: res.plants };
              break;
            }

            case 'query_grid_substations': {
              sourceName = 'Grid Substation Registry';
              const lat = clampLat(args.lat, targetCoords.lat);
              const lon = clampLon(args.lon, targetCoords.lon);
              const radiusKm = Number(args.radiusKm) || 100;
              const minKv = Number(args.minVoltageKv) || 0;
              targetCoords = { lat, lon };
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
              resultObj = { count: res.substations.length, substations: res.substations };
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
