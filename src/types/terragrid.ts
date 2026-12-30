export type AudienceMode = 'beginner' | 'engineer';

export interface Coordinates {
  lat: number;
  lon: number;
}

export interface GeocodeResult {
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  country?: string;
  region?: string;
  source: string;
}

export interface MonthlyClimatology {
  month: string;
  ghiKwhM2Day: number;
  clearSkyKwhM2Day: number;
  windSpeed50m: number;
  windSpeed10m: number;
  tempC: number;
}

export interface NasaPowerData {
  lat: number;
  lon: number;
  annualGhiKwhM2Day: number;
  annualClearSkyKwhM2Day: number;
  annualWindSpeed50m: number;
  annualWindSpeed10m: number;
  annualTempC: number;
  monthly: MonthlyClimatology[];
  source: string;
  dataQuality: 'live' | 'modeled';
  cached: boolean;
  fetchedAt: string;
}

export interface NrelResourceData {
  lat: number;
  lon: number;
  solarResourceClass: string;
  windResourceClass: string;
  pvCapacityFactorPct: number;
  windCapacityFactorPct: number;
  estimatedPvYieldMwhPerMw: number;
  estimatedWindYieldMwhPerMw: number;
  optimalTiltDeg: number;
  estimatedSolarLcoeUsdMwh: number;
  estimatedWindLcoeUsdMwh: number;
  hybridSuitabilityIndex: number;
  solarRating: 'High' | 'Moderate' | 'Low';
  windRating: 'High' | 'Moderate' | 'Low';
  primaryResource: 'Solar-Dominant' | 'Wind-Dominant' | 'Hybrid Solar + Wind' | 'Low Renewable Resource';
  verdictSummary: string;
  source: string;
  dataQuality: 'live' | 'modeled';
  cached: boolean;
}

export type FuelType = 'Solar' | 'Wind' | 'Hydro' | 'Natural Gas' | 'Nuclear' | 'Coal' | 'Storage';

export interface PowerPlant {
  id: string;
  name: string;
  fuelType: FuelType;
  capacityMw: number | null;
  status: 'Operating' | 'Construction' | 'Announced';
  country: string;
  lat: number;
  lon: number;
  distanceKm: number;
  owner?: string;
  source: string;
}

export interface GridSubstation {
  id: string;
  name: string;
  voltageKv: number | null;
  operator: string;
  substationType: 'Transmission' | 'Generation Step-Up' | 'Distribution';
  lat: number;
  lon: number;
  distanceKm: number;
  circuits?: number;
  source: string;
}

export interface EnrichedSpatialPayload {
  coordinates: Coordinates;
  locationLabel?: string;
  radiusKm: number;
  nasaPower?: NasaPowerData;
  nrelResource?: NrelResourceData;
  powerPlants: PowerPlant[];
  substations: GridSubstation[];
  cacheSummary: {
    hits: number;
    misses: number;
  };
}

export interface ToolTrace {
  id: string;
  toolName: string;
  sourceName: string;
  cacheStatus: 'HIT' | 'MISS' | 'BYPASS';
  durationMs: number;
  summary: string;
  args: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  audienceMode?: AudienceMode;
  toolTraces?: ToolTrace[];
  spatialPayload?: EnrichedSpatialPayload;
  error?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  coordinates: Coordinates;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface SpatialCacheEntry {
  key: string;
  connector: string;
  gridCell: string;
  hits: number;
  createdAt: string;
  expiresAt: string;
  ttlRemainingSec: number;
  sizeBytes: number;
  preview: string;
}

export interface SpatialCacheStats {
  totalEntries: number;
  totalHits: number;
  totalMisses: number;
  hitRatePct: number;
  entries: SpatialCacheEntry[];
}
