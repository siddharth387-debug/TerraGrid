import {
  GEM_PLANT_CATALOG,
  PRESET_ENERGY_HUBS,
  SUBSTATION_CATALOG,
} from './data/energyCatalog.ts';
import { spatialCache } from './spatialCache.ts';
import type {
  EnrichedSpatialPayload,
  FuelType,
  GeocodeResult,
  GridSubstation,
  MonthlyClimatology,
  NasaPowerData,
  NrelResourceData,
  PowerPlant,
} from '../src/types/terragrid.ts';

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_KEYS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 6500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function geocodeWithNominatim(query: string): Promise<GeocodeResult[]> {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('accept-language', 'en');
  url.searchParams.set('limit', '5');
  url.searchParams.set('q', query);

  const res = await fetchWithTimeout(
    url.toString(),
    {
      headers: {
        'User-Agent': 'TerraGrid-AI/1.0 (+https://github.com/siddharth387-debug/TerraGrid)',
        Accept: 'application/json',
      },
    },
    4000
  );
  if (!res.ok) return [];

  const data = (await res.json()) as Array<{
    display_name: string;
    name?: string;
    lat: string;
    lon: string;
    address?: { country?: string; state?: string; region?: string };
  }>;
  if (!Array.isArray(data) || data.length === 0) return [];

  return data.map((item) => ({
    name: item.name || item.display_name.split(',')[0] || query,
    displayName: item.display_name,
    lat: Number(Number(item.lat).toFixed(6)),
    lon: Number(Number(item.lon).toFixed(6)),
    country: item.address?.country,
    region: item.address?.state || item.address?.region,
    source: 'OpenStreetMap Nominatim Geocoder',
  }));
}

async function geocodeWithOpenMeteo(query: string): Promise<GeocodeResult[]> {
  const candidates = [query];
  const commaFirst = query.split(',')[0]?.trim();
  if (commaFirst && commaFirst.length >= 2 && commaFirst !== query) {
    candidates.push(commaFirst);
  }

  for (const candidate of candidates) {
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
    url.searchParams.set('name', candidate);
    url.searchParams.set('count', '5');
    url.searchParams.set('language', 'en');
    url.searchParams.set('format', 'json');

    const res = await fetchWithTimeout(url.toString(), { headers: { Accept: 'application/json' } }, 4000);
    if (!res.ok) continue;

    const json = (await res.json()) as {
      results?: Array<{
        name: string;
        latitude: number;
        longitude: number;
        country?: string;
        admin1?: string;
        admin2?: string;
      }>;
    };
    if (Array.isArray(json.results) && json.results.length > 0) {
      return json.results.map((item) => {
        const parts = [item.name, item.admin1, item.country].filter(Boolean);
        return {
          name: item.name,
          displayName: parts.join(', '),
          lat: Number(item.latitude.toFixed(6)),
          lon: Number(item.longitude.toFixed(6)),
          country: item.country,
          region: item.admin1 || item.admin2,
          source: 'Open-Meteo Geocoding API',
        };
      });
    }
  }
  return [];
}

async function geocodeWithPhoton(query: string): Promise<GeocodeResult[]> {
  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '5');
  url.searchParams.set('lang', 'en');

  const res = await fetchWithTimeout(url.toString(), { headers: { Accept: 'application/json' } }, 4000);
  if (!res.ok) return [];

  const json = (await res.json()) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] };
      properties?: { name?: string; state?: string; country?: string; city?: string };
    }>;
  };
  const features = json.features || [];
  const mapped: GeocodeResult[] = [];
  for (const f of features) {
    const coords = f.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;
    const props = f.properties || {};
    const name = props.name || props.city || query;
    const displayName = [props.name, props.city !== props.name ? props.city : undefined, props.state, props.country]
      .filter(Boolean)
      .join(', ');
    mapped.push({
      name,
      displayName: displayName || name,
      lat: Number(coords[1].toFixed(6)),
      lon: Number(coords[0].toFixed(6)),
      country: props.country,
      region: props.state,
      source: 'Photon OSM Geocoder',
    });
  }
  return mapped;
}

export async function geocodeQuery(query: string): Promise<{ results: GeocodeResult[]; cached: boolean }> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { results: PRESET_ENERGY_HUBS.slice(0, 5), cached: false };
  }

  // Direct coordinate input support (e.g. "30.395725, -23.599808")
  const coordMatch = trimmed.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lon = Number(coordMatch[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      const reversed = await reverseGeocode(lat, lon);
      return {
        results: [reversed.result],
        cached: reversed.cached,
      };
    }
  }

  const cacheKey = `geocode:${trimmed.toLowerCase()}`;
  const cachedVal = spatialCache.get<GeocodeResult[]>(cacheKey);
  if (cachedVal) {
    return { results: cachedVal, cached: true };
  }

  // Prefer Open-Meteo (~200ms, cloud-friendly) before Nominatim (often throttled on cloud IPs), keeping all fallbacks intact
  const providers = [geocodeWithOpenMeteo, geocodeWithNominatim, geocodeWithPhoton];
  for (const provider of providers) {
    try {
      const results = await provider(trimmed);
      if (results.length > 0) {
        spatialCache.set(
          cacheKey,
          'Geocoding Service',
          spatialCache.formatGridCell(results[0].lat, results[0].lon),
          results,
          `${results[0].name} (${results[0].lat}, ${results[0].lon})`
        );
        return { results, cached: false };
      }
    } catch {
      // Continue to next geocoding provider
    }
  }

  const hubMatches = PRESET_ENERGY_HUBS.filter(
    (h) =>
      h.name.toLowerCase().includes(trimmed.toLowerCase()) ||
      h.displayName.toLowerCase().includes(trimmed.toLowerCase())
  );

  if (hubMatches.length > 0) {
    spatialCache.set(
      cacheKey,
      'Geocoding Service',
      spatialCache.formatGridCell(hubMatches[0].lat, hubMatches[0].lon),
      hubMatches,
      `${hubMatches[0].name} (Hub Fallback)`
    );
    return { results: hubMatches, cached: false };
  }

  throw new Error(`No coordinates found for "${trimmed}". Try a city, region, or "lat, lon" coordinates.`);
}

export async function reverseGeocode(lat: number, lon: number): Promise<{ result: GeocodeResult; cached: boolean }> {
  const cell = spatialCache.formatGridCell(lat, lon, 2);
  const cacheKey = `revgeo:${cell}`;
  const cachedVal = spatialCache.get<GeocodeResult>(cacheKey);
  if (cachedVal) {
    return { result: { ...cachedVal, lat, lon }, cached: true };
  }

  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('accept-language', 'en');
    url.searchParams.set('lat', lat.toFixed(6));
    url.searchParams.set('lon', lon.toFixed(6));
    url.searchParams.set('zoom', '8');

    const res = await fetchWithTimeout(
      url.toString(),
      {
        headers: {
          'User-Agent': 'TerraGrid-AI/1.0 (+https://github.com/siddharth387-debug/TerraGrid)',
          Accept: 'application/json',
        },
      },
      3500
    );

    if (res.ok) {
      const data = (await res.json()) as {
        display_name?: string;
        name?: string;
        address?: { country?: string; state?: string; county?: string };
        error?: string;
      };
      if (data.display_name && !data.error) {
        const result: GeocodeResult = {
          name: data.name || data.address?.state || data.address?.country || `Site ${lat.toFixed(2)}, ${lon.toFixed(2)}`,
          displayName: data.display_name,
          lat: Number(lat.toFixed(6)),
          lon: Number(lon.toFixed(6)),
          country: data.address?.country,
          region: data.address?.state || data.address?.county,
          source: 'OpenStreetMap Nominatim',
        };
        spatialCache.set(cacheKey, 'Geocoding Service', cell, result, result.displayName);
        return { result, cached: false };
      }
    }
  } catch {
    // Fall back to BigDataCloud reverse geocoder below
  }

  try {
    const bdcUrl = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client');
    bdcUrl.searchParams.set('latitude', lat.toFixed(6));
    bdcUrl.searchParams.set('longitude', lon.toFixed(6));
    bdcUrl.searchParams.set('localityLanguage', 'en');

    const res = await fetchWithTimeout(bdcUrl.toString(), { headers: { Accept: 'application/json' } }, 3500);
    if (res.ok) {
      const data = (await res.json()) as {
        city?: string;
        locality?: string;
        principalSubdivision?: string;
        countryName?: string;
      };
      const parts = [data.city || data.locality, data.principalSubdivision, data.countryName].filter(Boolean);
      if (parts.length > 0) {
        const result: GeocodeResult = {
          name: data.city || data.locality || data.principalSubdivision || data.countryName || 'Site',
          displayName: parts.join(', '),
          lat: Number(lat.toFixed(6)),
          lon: Number(lon.toFixed(6)),
          country: data.countryName,
          region: data.principalSubdivision,
          source: 'BigDataCloud Reverse Geocoder',
        };
        spatialCache.set(cacheKey, 'Geocoding Service', cell, result, result.displayName);
        return { result, cached: false };
      }
    }
  } catch {
    // Ocean or offline location fallback
  }

  const oceanFallback: GeocodeResult = {
    name: `Coordinate ${lat.toFixed(4)}, ${lon.toFixed(4)}`,
    displayName: `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'} (Offshore / Remote Sector)`,
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    source: 'WGS84 Geodetic Coordinate',
  };
  spatialCache.set(cacheKey, 'Geocoding Service', cell, oceanFallback, oceanFallback.displayName);
  return { result: oceanFallback, cached: false };
}

function buildClimatologyFallback(lat: number, lon: number): NasaPowerData {
  const absLat = Math.abs(lat);
  const baseGhi = Math.max(2.1, Math.min(6.9, 6.4 - (absLat / 90) * 4.2));
  const baseWind = Math.max(3.6, Math.min(10.8, 5.1 + (absLat / 90) * 4.4));
  const baseTemp = Math.max(-5, Math.min(29, 28 - (absLat / 90) * 34));
  const phaseShift = lat >= 0 ? 0 : 6;

  const monthly: MonthlyClimatology[] = MONTH_LABELS.map((month, idx) => {
    const seasonal = Math.cos(((idx - 5 + phaseShift) / 12) * Math.PI * 2);
    const ghi = Number((baseGhi + seasonal * Math.min(1.6, absLat * 0.035)).toFixed(2));
    const clearSky = Number((ghi * 1.24).toFixed(2));
    const wind50 = Number((baseWind - seasonal * 0.9).toFixed(2));
    const wind10 = Number((wind50 * 0.78).toFixed(2));
    const temp = Number((baseTemp + seasonal * Math.min(11, absLat * 0.24)).toFixed(1));
    return {
      month,
      ghiKwhM2Day: Math.max(0.8, ghi),
      clearSkyKwhM2Day: Math.max(1.1, clearSky),
      windSpeed50m: Math.max(2.1, wind50),
      windSpeed10m: Math.max(1.5, wind10),
      tempC: temp,
    };
  });

  const avg = (fn: (m: MonthlyClimatology) => number) =>
    Number((monthly.reduce((acc, m) => acc + fn(m), 0) / 12).toFixed(2));

  return {
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    annualGhiKwhM2Day: avg((m) => m.ghiKwhM2Day),
    annualClearSkyKwhM2Day: avg((m) => m.clearSkyKwhM2Day),
    annualWindSpeed50m: avg((m) => m.windSpeed50m),
    annualWindSpeed10m: avg((m) => m.windSpeed10m),
    annualTempC: Number(avg((m) => m.tempC).toFixed(1)),
    monthly,
    source: 'NASA POWER Analytical Climatology Fallback',
    dataQuality: 'modeled',
    cached: false,
    fetchedAt: new Date().toISOString(),
  };
}

const inflightNasaPromises = new Map<string, Promise<NasaPowerData>>();

export async function fetchNasaPowerSolarWind(lat: number, lon: number): Promise<NasaPowerData> {
  const cell = spatialCache.formatGridCell(lat, lon, 2);
  const cacheKey = `nasapower:${cell}`;
  const cached = spatialCache.get<NasaPowerData>(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const inflight = inflightNasaPromises.get(cacheKey);
  if (inflight) {
    const shared = await inflight;
    return { ...shared, cached: true };
  }

  const requestPromise = (async (): Promise<NasaPowerData> => {
    try {
      const url = new URL('https://power.larc.nasa.gov/api/temporal/climatology/point');
      url.searchParams.set('parameters', 'ALLSKY_SFC_SW_DWN,CLRSKY_SFC_SW_DWN,WS50M,WS10M,T2M');
      url.searchParams.set('community', 'RE');
      url.searchParams.set('longitude', lon.toFixed(4));
      url.searchParams.set('latitude', lat.toFixed(4));
      url.searchParams.set('format', 'JSON');

      const res = await fetchWithTimeout(url.toString(), { headers: { Accept: 'application/json' } }, 8000);
      if (!res.ok) {
        throw new Error(`NASA POWER HTTP ${res.status}`);
      }

      const json = (await res.json()) as {
        properties?: {
          parameter?: Record<string, Record<string, number>>;
        };
      };

      const param = json.properties?.parameter;
      if (!param?.ALLSKY_SFC_SW_DWN || !param?.WS50M) {
        throw new Error('NASA POWER incomplete payload');
      }

      const sanitize = (val: number | undefined, fallback: number) =>
        val === undefined || val <= -900 ? fallback : Number(val.toFixed(2));

      const monthly: MonthlyClimatology[] = MONTH_KEYS.map((mk, idx) => ({
        month: MONTH_LABELS[idx],
        ghiKwhM2Day: sanitize(param.ALLSKY_SFC_SW_DWN[mk], 4.5),
        clearSkyKwhM2Day: sanitize(param.CLRSKY_SFC_SW_DWN?.[mk], 5.8),
        windSpeed50m: sanitize(param.WS50M[mk], 6.0),
        windSpeed10m: sanitize(param.WS10M?.[mk], 4.6),
        tempC: sanitize(param.T2M?.[mk], 15.0),
      }));

      const data: NasaPowerData = {
        lat: Number(lat.toFixed(6)),
        lon: Number(lon.toFixed(6)),
        annualGhiKwhM2Day: sanitize(param.ALLSKY_SFC_SW_DWN.ANN, monthly[0].ghiKwhM2Day),
        annualClearSkyKwhM2Day: sanitize(param.CLRSKY_SFC_SW_DWN?.ANN, monthly[0].clearSkyKwhM2Day),
        annualWindSpeed50m: sanitize(param.WS50M.ANN, monthly[0].windSpeed50m),
        annualWindSpeed10m: sanitize(param.WS10M?.ANN, monthly[0].windSpeed10m),
        annualTempC: sanitize(param.T2M?.ANN, monthly[0].tempC),
        monthly,
        source: 'NASA POWER Solar & Wind API (CERES/MERRA-2 Climatology)',
        dataQuality: 'live',
        cached: false,
        fetchedAt: new Date().toISOString(),
      };

      spatialCache.set(
        cacheKey,
        'NASA POWER Solar & Wind API',
        cell,
        data,
        `GHI ${data.annualGhiKwhM2Day} kWh/m²/d · Wind ${data.annualWindSpeed50m} m/s`
      );
      return data;
    } catch {
      const fallback = buildClimatologyFallback(lat, lon);
      spatialCache.set(
        cacheKey,
        'NASA POWER Solar & Wind API',
        cell,
        fallback,
        `GHI ${fallback.annualGhiKwhM2Day} kWh/m²/d (Model Fallback)`
      );
      return fallback;
    } finally {
      inflightNasaPromises.delete(cacheKey);
    }
  })();

  inflightNasaPromises.set(cacheKey, requestPromise);
  return requestPromise;
}

export async function fetchNrelResourceData(lat: number, lon: number, nasaData?: NasaPowerData): Promise<NrelResourceData> {
  const cell = spatialCache.formatGridCell(lat, lon, 2);
  const cacheKey = `nrel:${cell}`;
  const cached = spatialCache.get<NrelResourceData>(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const solarBase = nasaData ?? (await fetchNasaPowerSolarWind(lat, lon));
  const ghi = solarBase.annualGhiKwhM2Day;
  const optimalTiltDeg = Math.round(Math.min(50, Math.max(8, Math.abs(lat) * 0.82)));
  let sourceLabel = 'NREL Resource Yield Model (calibrated to NASA POWER)';
  let dataQuality: 'live' | 'modeled' = 'modeled';

  // Baseline NASA-calibrated PVWatts-style capacity factor with temperature derating
  const tempPenalty = Math.max(0, (solarBase.annualTempC - 20) * 0.003);
  let pvCf = Math.max(9.5, Math.min(34.5, (ghi / 24) * 100 * 1.12 * (1 - tempPenalty)));
  let pvYield = Math.round((pvCf / 100) * 8760);

  // Try official NREL PVWatts v8 API (developer.nlr.gov) for live AC yield & capacity factor
  try {
    const nrelKey = process.env.NREL_API_KEY || 'DEMO_KEY';
    const url = new URL('https://developer.nlr.gov/api/pvwatts/v8.json');
    url.searchParams.set('api_key', nrelKey);
    url.searchParams.set('lat', lat.toFixed(4));
    url.searchParams.set('lon', lon.toFixed(4));
    url.searchParams.set('system_capacity', '1000'); // 1 MW DC reference plant
    url.searchParams.set('azimuth', lat >= 0 ? '180' : '0');
    url.searchParams.set('tilt', String(optimalTiltDeg));
    url.searchParams.set('array_type', '1'); // Fixed open rack
    url.searchParams.set('module_type', '0'); // Standard
    url.searchParams.set('losses', '14');

    const res = await fetchWithTimeout(url.toString(), { headers: { Accept: 'application/json' } }, 5500);
    if (res.ok) {
      const json = (await res.json()) as {
        outputs?: {
          ac_annual?: number;
          capacity_factor?: number;
        };
      };
      const apiCf = json.outputs?.capacity_factor;
      const apiAcAnnualKwh = json.outputs?.ac_annual;
      if (
        typeof apiCf === 'number' &&
        apiCf > 0 &&
        typeof apiAcAnnualKwh === 'number' &&
        apiAcAnnualKwh > 0
      ) {
        pvCf = apiCf;
        pvYield = Math.round(apiAcAnnualKwh / 1000); // kWh per 1 MW -> MWh/MW
        sourceLabel = 'NREL PVWatts v8 API (NSRDB)';
        dataQuality = 'live';
      }
    }
  } catch {
    // Fall back to NASA POWER calibrated yield when outside NSRDB station bounds or DEMO_KEY throttles
  }

  // IEC / NREL Wind Power Class estimation at 80m-100m hub extrapolation (power law alpha=0.14)
  const v80 = solarBase.annualWindSpeed50m * Math.pow(80 / 50, 0.14);
  const windCf = Math.max(11.0, Math.min(62.0, ((Math.pow(v80, 2.3) / Math.pow(11.5, 2.3)) * 52)));
  const windYield = Math.round((windCf / 100) * 8760);

  const solarClass =
    ghi >= 5.75
      ? 'Class 1 · Exceptional Solar'
      : ghi >= 4.75
      ? 'Class 2 · High Solar'
      : ghi >= 3.75
      ? 'Class 3 · Moderate Solar'
      : 'Class 4 · Low Solar';

  const windClass =
    v80 >= 8.2
      ? 'Class 6–7 · Superb Wind'
      : v80 >= 7.0
      ? 'Class 4–5 · Excellent Wind'
      : v80 >= 5.5
      ? 'Class 2–3 · Moderate Wind'
      : 'Class 1 · Low Wind';

  const estimatedSolarLcoeUsdMwh = Number((1050000 * 0.082 / Math.max(800, pvYield)).toFixed(1));
  const estimatedWindLcoeUsdMwh = Number((1380000 * 0.085 / Math.max(1000, windYield)).toFixed(1));
  const hybridSuitabilityIndex = Math.round(Math.min(99, pvCf * 1.45 + windCf * 0.95));

  const solarRating: 'High' | 'Moderate' | 'Low' =
    ghi >= 4.75 || pvCf >= 20 ? 'High' : ghi >= 3.75 || pvCf >= 15 ? 'Moderate' : 'Low';
  const windRating: 'High' | 'Moderate' | 'Low' =
    v80 >= 6.8 || windCf >= 28 ? 'High' : v80 >= 5.5 || windCf >= 18 ? 'Moderate' : 'Low';

  let primaryResource: NrelResourceData['primaryResource'] = 'Low Renewable Resource';
  if (solarRating === 'High' && windRating === 'High') {
    primaryResource = 'Hybrid Solar + Wind';
  } else if (solarRating === 'High' || (solarRating === 'Moderate' && windRating === 'Low')) {
    primaryResource = 'Solar-Dominant';
  } else if (windRating === 'High' || (windRating === 'Moderate' && solarRating === 'Low')) {
    primaryResource = 'Wind-Dominant';
  } else if (solarRating === 'Moderate' && windRating === 'Moderate') {
    primaryResource = 'Hybrid Solar + Wind';
  }

  const verdictSummary = `${primaryResource} · Solar ${solarRating} (${ghi} kWh/m²/d, ${pvCf.toFixed(1)}% PV CF) vs Wind ${windRating} (${solarBase.annualWindSpeed50m} m/s @50m, ${windCf.toFixed(1)}% Wind CF)`;

  const nrelData: NrelResourceData = {
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    solarResourceClass: solarClass,
    windResourceClass: windClass,
    pvCapacityFactorPct: Number(pvCf.toFixed(1)),
    windCapacityFactorPct: Number(windCf.toFixed(1)),
    estimatedPvYieldMwhPerMw: pvYield,
    estimatedWindYieldMwhPerMw: windYield,
    optimalTiltDeg,
    estimatedSolarLcoeUsdMwh,
    estimatedWindLcoeUsdMwh,
    hybridSuitabilityIndex,
    solarRating,
    windRating,
    primaryResource,
    verdictSummary,
    source: sourceLabel,
    dataQuality,
    cached: false,
  };

  spatialCache.set(
    cacheKey,
    'NREL Resource Data',
    cell,
    nrelData,
    `PV CF ${nrelData.pvCapacityFactorPct}% · Wind CF ${nrelData.windCapacityFactorPct}%`
  );
  return nrelData;
}

function mapOsmFuelType(rawSource: string | undefined): FuelType {
  const s = (rawSource || '').toLowerCase();
  if (s.includes('solar') || s.includes('photovoltaic')) return 'Solar';
  if (s.includes('wind')) return 'Wind';
  if (s.includes('hydro') || s.includes('water')) return 'Hydro';
  if (s.includes('nuclear')) return 'Nuclear';
  if (s.includes('coal')) return 'Coal';
  if (s.includes('battery') || s.includes('storage')) return 'Storage';
  return 'Natural Gas';
}

function parseMw(rawOutput: string | undefined): number | null {
  if (!rawOutput) return null;
  const num = parseFloat(rawOutput.replace(/[^\d.]/g, ''));
  if (Number.isNaN(num) || num <= 0) return null;
  if (rawOutput.toLowerCase().includes('gw')) return Math.round(num * 1000);
  if (rawOutput.toLowerCase().includes('kw')) return Math.max(1, Math.round(num / 1000));
  return Math.round(num);
}

interface OverpassElement {
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

// Serialize Overpass requests to respect Overpass's strict 2-concurrent-slots-per-IP limit on shared cloud hosts
let overpassQueue: Promise<unknown> = Promise.resolve();

async function executeOverpassQuery(
  overpassQuery: string
): Promise<{ elements: OverpassElement[]; ok: boolean }> {
  const run = async (): Promise<{ elements: OverpassElement[]; ok: boolean }> => {
    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const res = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'User-Agent': 'TerraGrid-AI/1.0 (+https://github.com/siddharth387-debug/TerraGrid)',
              Accept: 'application/json',
            },
            body: `data=${encodeURIComponent(overpassQuery)}`,
          },
          4000
        );
        if (!res.ok) continue;
        const json = (await res.json()) as { elements?: OverpassElement[] };
        if (Array.isArray(json.elements)) {
          return { elements: json.elements, ok: true };
        }
      } catch {
        // Try next Overpass endpoint
      }
    }
    return { elements: [], ok: false };
  };

  const next = overpassQueue.then(run, run);
  overpassQueue = next.catch(() => undefined);
  return next;
}

export async function searchGemPowerPlants(
  lat: number,
  lon: number,
  radiusKm = 120,
  fuelTypeFilter?: string
): Promise<{ plants: PowerPlant[]; cached: boolean }> {
  const cell = spatialCache.formatGridCell(lat, lon, 1);
  const clampedRadius = Math.min(350, Math.max(10, radiusKm));
  const cacheKey = `gem:${cell}:${clampedRadius}:${(fuelTypeFilter || 'all').toLowerCase()}`;
  const cached = spatialCache.get<PowerPlant[]>(cacheKey);
  if (cached) {
    return { plants: cached, cached: true };
  }

  // 1. Query curated GEM catalog records within radius
  const catalogMatches: PowerPlant[] = GEM_PLANT_CATALOG.map((p) => ({
    ...p,
    distanceKm: haversineKm(lat, lon, p.lat, p.lon),
    source: 'Global Energy Monitor Plant DB',
  })).filter((p) => p.distanceKm <= clampedRadius);

  // 2. Query live OpenStreetMap Overpass API for real regional power=plant nodes/ways
  const queryRadiusM = Math.min(75000, clampedRadius * 1000);
  const overpassQuery = `[out:json][timeout:7];(node["power"="plant"](around:${queryRadiusM},${lat},${lon});way["power"="plant"](around:${queryRadiusM},${lat},${lon}););out center 18;`;
  const overpass = await executeOverpassQuery(overpassQuery);

  const osmMatches: PowerPlant[] = [];
  for (const el of overpass.elements) {
    const pLat = el.lat ?? el.center?.lat;
    const pLon = el.lon ?? el.center?.lon;
    if (typeof pLat !== 'number' || typeof pLon !== 'number') continue;
    const tags = el.tags || {};
    const name = tags.name || tags['name:en'] || `Regional Generation Facility #${el.id}`;
    osmMatches.push({
      id: `OSM-PLANT-${el.id}`,
      name,
      fuelType: mapOsmFuelType(tags['plant:source'] || tags['generator:source']),
      capacityMw: parseMw(tags['plant:output:electricity']),
      status: tags.construction ? 'Construction' : 'Operating',
      country: tags['addr:country'] || 'Regional Grid',
      lat: Number(pLat.toFixed(5)),
      lon: Number(pLon.toFixed(5)),
      distanceKm: haversineKm(lat, lon, pLat, pLon),
      owner: tags.operator || 'Grid Operator',
      source: 'GEM / OSM Power Registry',
    });
  }

  // Merge and deduplicate by approximate proximity/name
  const combined = [...catalogMatches];
  for (const osm of osmMatches) {
    const duplicate = combined.some(
      (c) =>
        c.name.toLowerCase() === osm.name.toLowerCase() ||
        haversineKm(c.lat, c.lon, osm.lat, osm.lon) < 2.5
    );
    if (!duplicate) {
      combined.push(osm);
    }
  }

  const normalizedFilter = fuelTypeFilter?.trim().toLowerCase();
  const filtered = normalizedFilter && normalizedFilter !== 'all'
    ? combined.filter((p) => p.fuelType.toLowerCase().includes(normalizedFilter))
    : combined;

  filtered.sort((a, b) => a.distanceKm - b.distanceKm);
  const topPlants = filtered.slice(0, 20);

  // Avoid locking in empty Overpass failures for 30 minutes
  if (overpass.ok || topPlants.length > 0) {
    const ttlMs = overpass.ok ? undefined : 60_000;
    spatialCache.set(
      cacheKey,
      'Global Energy Monitor Plant DB',
      cell,
      topPlants,
      `${topPlants.length} plants within ${clampedRadius} km`,
      ttlMs
    );
  }

  return { plants: topPlants, cached: false };
}

function parseVoltageKv(rawVoltage: string | undefined): number | null {
  if (!rawVoltage) return null;
  const parts = rawVoltage.split(';').map((s) => parseFloat(s.replace(/[^\d.]/g, ''))).filter((n) => !Number.isNaN(n) && n > 0);
  if (parts.length === 0) return null;
  const maxVal = Math.max(...parts);
  return maxVal > 1000 ? Math.round(maxVal / 1000) : Math.round(maxVal);
}

export async function queryGridSubstations(
  lat: number,
  lon: number,
  radiusKm = 100,
  minVoltageKv = 0
): Promise<{ substations: GridSubstation[]; cached: boolean }> {
  const cell = spatialCache.formatGridCell(lat, lon, 1);
  const clampedRadius = Math.min(350, Math.max(10, radiusKm));
  const cacheKey = `subs:${cell}:${clampedRadius}:${minVoltageKv}`;
  const cached = spatialCache.get<GridSubstation[]>(cacheKey);
  if (cached) {
    return { substations: cached, cached: true };
  }

  const catalogMatches: GridSubstation[] = SUBSTATION_CATALOG.map((s) => ({
    ...s,
    distanceKm: haversineKm(lat, lon, s.lat, s.lon),
    source: 'Grid Substation Registry',
  })).filter((s) => s.distanceKm <= clampedRadius);

  const queryRadiusM = Math.min(50000, clampedRadius * 1000);
  const overpassQuery = `[out:json][timeout:7];(node["power"="substation"](around:${queryRadiusM},${lat},${lon});way["power"="substation"](around:${queryRadiusM},${lat},${lon}););out center 18;`;
  const overpass = await executeOverpassQuery(overpassQuery);

  const osmSubs: GridSubstation[] = [];
  for (const el of overpass.elements) {
    const sLat = el.lat ?? el.center?.lat;
    const sLon = el.lon ?? el.center?.lon;
    if (typeof sLat !== 'number' || typeof sLon !== 'number') continue;
    const tags = el.tags || {};
    const voltageKv = parseVoltageKv(tags.voltage);
    const rawType = (tags.substation || '').toLowerCase();
    const substationType = rawType.includes('generation')
      ? 'Generation Step-Up'
      : (voltageKv !== null && voltageKv >= 110) || rawType.includes('transmission')
      ? 'Transmission'
      : 'Distribution';

    osmSubs.push({
      id: `OSM-SUB-${el.id}`,
      name:
        tags.name ||
        tags.ref ||
        (voltageKv !== null
          ? `Substation ${voltageKv}kV #${String(el.id).slice(-4)}`
          : `Substation (Unrated) #${String(el.id).slice(-4)}`),
      voltageKv,
      operator: tags.operator || 'Regional Transmission Utility',
      substationType,
      lat: Number(sLat.toFixed(5)),
      lon: Number(sLon.toFixed(5)),
      distanceKm: haversineKm(lat, lon, sLat, sLon),
      source: 'OSM Utility Substation Registry',
    });
  }

  const combined = [...catalogMatches];
  for (const osm of osmSubs) {
    const duplicate = combined.some((c) => haversineKm(c.lat, c.lon, osm.lat, osm.lon) < 1.5);
    if (!duplicate) {
      combined.push(osm);
    }
  }

  const filtered = combined
    .filter((s) => (minVoltageKv <= 0 ? true : s.voltageKv !== null && s.voltageKv >= minVoltageKv))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 24);

  if (overpass.ok || filtered.length > 0) {
    const ttlMs = overpass.ok ? undefined : 60_000;
    spatialCache.set(
      cacheKey,
      'Grid Substation Registry',
      cell,
      filtered,
      `${filtered.length} substations (min ${minVoltageKv} kV)`,
      ttlMs
    );
  }

  return { substations: filtered, cached: false };
}

export async function getEnrichedSpatialIntel(
  lat: number,
  lon: number,
  radiusKm = 120
): Promise<EnrichedSpatialPayload> {
  const [geo, nasaPower, gemResult, subResult] = await Promise.all([
    reverseGeocode(lat, lon),
    fetchNasaPowerSolarWind(lat, lon),
    searchGemPowerPlants(lat, lon, radiusKm),
    queryGridSubstations(lat, lon, radiusKm),
  ]);

  const nrelResource = await fetchNrelResourceData(lat, lon, nasaPower);

  const hits = [geo.cached, nasaPower.cached, nrelResource.cached, gemResult.cached, subResult.cached].filter(Boolean).length;
  const misses = 5 - hits;

  return {
    coordinates: { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) },
    locationLabel: geo.result.displayName,
    radiusKm,
    nasaPower,
    nrelResource,
    powerPlants: gemResult.plants,
    substations: subResult.substations,
    cacheSummary: { hits, misses },
  };
}
