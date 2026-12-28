import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Compass, Layers, Minus, Plus } from 'lucide-react';
import type {
  Coordinates,
  GridSubstation,
  PowerPlant,
} from '../types/terragrid';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

interface GeoJsonFeature {
  type: 'Feature';
  properties: Record<string, unknown>;
  geometry:
    | { type: 'Point'; coordinates: [number, number] }
    | { type: 'LineString'; coordinates: [number, number][] }
    | { type: 'Polygon'; coordinates: [number, number][][] };
}

interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
}

interface MapLibreVectorMapProps {
  coordinates: Coordinates;
  radiusKm: number;
  powerPlants: PowerPlant[];
  substations: GridSubstation[];
  isLoading?: boolean;
  onChangeRadiusKm?: (radiusKm: number) => void;
  onSelectCoordinates: (coords: Coordinates) => void;
  onHoverCoordinates: (coords: Coordinates | null) => void;
}

const FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  name: 'TerraGrid Offline Vector Grid',
  sources: {
    graticule: {
      type: 'geojson',
      data: buildGraticuleGeoJson(),
    },
  },
  layers: [
    {
      id: 'bg',
      type: 'background',
      paint: {
        'background-color': '#ECEEE5',
      },
    },
    {
      id: 'graticule-lines',
      type: 'line',
      source: 'graticule',
      paint: {
        'line-color': '#CFD6C4',
        'line-width': 1,
      },
    },
  ],
};

function buildGraticuleGeoJson(): GeoJsonFeatureCollection {
  const features: GeoJsonFeature[] = [];
  for (let lat = -80; lat <= 80; lat += 10) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [-180, lat],
          [180, lat],
        ],
      },
    });
  }
  for (let lon = -180; lon <= 180; lon += 15) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [lon, -85],
          [lon, 85],
        ],
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

function createCirclePolygon(lat: number, lon: number, radiusKm: number, steps = 64): GeoJsonFeatureCollection {
  const coords: [number, number][] = [];
  const distanceX = radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180) || 1);
  const distanceY = radiusKm / 110.574;

  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * (2 * Math.PI);
    const x = lon + distanceX * Math.cos(theta);
    const y = Math.max(-85, Math.min(85, lat + distanceY * Math.sin(theta)));
    coords.push([x, y]);
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [coords],
        },
      },
    ],
  };
}

function fuelColor(fuelType: string): string {
  switch (fuelType) {
    case 'Solar':
      return '#B87314';
    case 'Wind':
      return '#1F6878';
    case 'Storage':
      return '#4C6429';
    case 'Hydro':
      return '#2A7B9B';
    case 'Nuclear':
      return '#5B4B8A';
    default:
      return '#525E44';
  }
}

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export const MapLibreVectorMap: React.FC<MapLibreVectorMapProps> = ({
  coordinates,
  radiusKm,
  powerPlants,
  substations,
  isLoading = false,
  onChangeRadiusKm,
  onSelectCoordinates,
  onHoverCoordinates,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const styleReadyRef = useRef(false);
  const fallbackAppliedRef = useRef(false);

  const [showPlants, setShowPlants] = useState(true);
  const [showSubstations, setShowSubstations] = useState(true);
  const [showRadius, setShowRadius] = useState(true);

  const latestPropsRef = useRef({
    coordinates,
    radiusKm,
    powerPlants,
    substations,
    showPlants,
    showSubstations,
    showRadius,
  });
  latestPropsRef.current = {
    coordinates,
    radiusKm,
    powerPlants,
    substations,
    showPlants,
    showSubstations,
    showRadius,
  };

  const syncLayers = (map: maplibregl.Map) => {
    const state = latestPropsRef.current;

    const radiusData = createCirclePolygon(
      state.coordinates.lat,
      state.coordinates.lon,
      state.radiusKm
    );

    const plantGeoJson: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: state.powerPlants.map((p) => ({
        type: 'Feature',
        properties: {
          id: p.id,
          name: p.name,
          fuelType: p.fuelType,
          capacityMw: p.capacityMw,
          markerMw: p.capacityMw ?? 50,
          status: p.status,
          distanceKm: p.distanceKm,
          owner: p.owner || 'Operator',
          source: p.source,
          color: fuelColor(p.fuelType),
        },
        geometry: {
          type: 'Point',
          coordinates: [p.lon, p.lat],
        },
      })),
    };

    const subGeoJson: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: state.substations.map((s) => ({
        type: 'Feature',
        properties: {
          id: s.id,
          name: s.name,
          voltageKv: s.voltageKv,
          operator: s.operator,
          substationType: s.substationType,
          distanceKm: s.distanceKm,
          source: s.source,
        },
        geometry: {
          type: 'Point',
          coordinates: [s.lon, s.lat],
        },
      })),
    };

    const interconnectGeoJson: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features: state.substations.slice(0, 3).map((s) => ({
        type: 'Feature',
        properties: {
          voltageKv: s.voltageKv,
        },
        geometry: {
          type: 'LineString',
          coordinates: [
            [state.coordinates.lon, state.coordinates.lat],
            [s.lon, s.lat],
          ],
        },
      })),
    };

    if (!map.getSource('tg-radius')) {
      map.addSource('tg-radius', { type: 'geojson', data: radiusData });
      map.addLayer({
        id: 'tg-radius-fill',
        type: 'fill',
        source: 'tg-radius',
        paint: {
          'fill-color': '#4C6429',
          'fill-opacity': 0.06,
        },
      });
      map.addLayer({
        id: 'tg-radius-outline',
        type: 'line',
        source: 'tg-radius',
        paint: {
          'line-color': '#3E5123',
          'line-width': 1.5,
          'line-dasharray': [4, 3],
          'line-opacity': 0.55,
        },
      });
    } else {
      (map.getSource('tg-radius') as maplibregl.GeoJSONSource).setData(radiusData);
    }

    if (!map.getSource('tg-interconnect')) {
      map.addSource('tg-interconnect', { type: 'geojson', data: interconnectGeoJson });
      map.addLayer({
        id: 'tg-interconnect-lines',
        type: 'line',
        source: 'tg-interconnect',
        paint: {
          'line-color': '#273317',
          'line-width': 1.25,
          'line-dasharray': [2, 2],
          'line-opacity': 0.55,
        },
      });
    } else {
      (map.getSource('tg-interconnect') as maplibregl.GeoJSONSource).setData(interconnectGeoJson);
    }

    if (!map.getSource('tg-plants')) {
      map.addSource('tg-plants', { type: 'geojson', data: plantGeoJson });
      map.addLayer({
        id: 'tg-plants-circles',
        type: 'circle',
        source: 'tg-plants',
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['get', 'markerMw'],
            50,
            6,
            500,
            9,
            1500,
            13,
          ],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#FFFFFF',
          'circle-stroke-width': 1.75,
          'circle-opacity': 0.92,
        },
      });
    } else {
      (map.getSource('tg-plants') as maplibregl.GeoJSONSource).setData(plantGeoJson);
    }

    if (!map.getSource('tg-substations')) {
      map.addSource('tg-substations', { type: 'geojson', data: subGeoJson });
      map.addLayer({
        id: 'tg-substations-ring',
        type: 'circle',
        source: 'tg-substations',
        paint: {
          'circle-radius': 6.5,
          'circle-color': '#FFFFFF',
          'circle-stroke-color': '#273317',
          'circle-stroke-width': 2.5,
        },
      });
      map.addLayer({
        id: 'tg-substations-core',
        type: 'circle',
        source: 'tg-substations',
        paint: {
          'circle-radius': 2.5,
          'circle-color': '#273317',
        },
      });
    } else {
      (map.getSource('tg-substations') as maplibregl.GeoJSONSource).setData(subGeoJson);
    }

    if (map.getLayer('tg-radius-fill')) {
      const vis = state.showRadius ? 'visible' : 'none';
      map.setLayoutProperty('tg-radius-fill', 'visibility', vis);
      map.setLayoutProperty('tg-radius-outline', 'visibility', vis);
    }
    if (map.getLayer('tg-plants-circles')) {
      map.setLayoutProperty('tg-plants-circles', 'visibility', state.showPlants ? 'visible' : 'none');
    }
    if (map.getLayer('tg-substations-ring')) {
      const subVis = state.showSubstations ? 'visible' : 'none';
      map.setLayoutProperty('tg-substations-ring', 'visibility', subVis);
      map.setLayoutProperty('tg-substations-core', 'visibility', subVis);
      map.setLayoutProperty('tg-interconnect-lines', 'visibility', subVis);
    }
  };

  useEffect(() => {
    if (!containerRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
      center: [coordinates.lon, coordinates.lat],
      zoom: 7.2,
      attributionControl: false,
    });

    mapRef.current = map;

    const el = document.createElement('div');
    el.className = 'w-5 h-5 rounded-full border-2 border-white bg-[#273317] shadow-md flex items-center justify-center';
    const inner = document.createElement('div');
    inner.className = 'w-1.5 h-1.5 rounded-full bg-[#EBF0E2]';
    el.appendChild(inner);

    const marker = new maplibregl.Marker({ element: el })
      .setLngLat([coordinates.lon, coordinates.lat])
      .addTo(map);
    markerRef.current = marker;

    const handleReady = () => {
      styleReadyRef.current = true;
      syncLayers(map);
    };

    map.on('load', handleReady);
    map.on('style.load', handleReady);

    map.on('error', () => {
      if (!styleReadyRef.current && !fallbackAppliedRef.current) {
        fallbackAppliedRef.current = true;
        map.setStyle(FALLBACK_STYLE);
      }
    });

    map.on('mousemove', (e: maplibregl.MapMouseEvent) => {
      onHoverCoordinates({
        lat: Number(e.lngLat.lat.toFixed(6)),
        lon: Number(e.lngLat.lng.toFixed(6)),
      });
    });

    map.on('mouseout', () => {
      onHoverCoordinates(null);
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      const featureLayers = ['tg-plants-circles', 'tg-substations-ring'].filter((id) =>
        Boolean(map.getLayer(id))
      );
      const hitFeatures = featureLayers.length > 0 ? map.queryRenderedFeatures(e.point, { layers: featureLayers }) : [];

      if (hitFeatures.length > 0) {
        const feat = hitFeatures[0];
        const props = (feat.properties || {}) as Record<string, unknown>;
        const coords = (feat.geometry as { coordinates: [number, number] }).coordinates;

        if (popupRef.current) {
          popupRef.current.remove();
        }

        const isPlant = feat.layer.id === 'tg-plants-circles';
        const capLabel =
          props.capacityMw !== null && props.capacityMw !== undefined && props.capacityMw !== ''
            ? `${escapeHtml(String(props.capacityMw))} MW`
            : 'Unrated';
        const voltLabel =
          props.voltageKv !== null && props.voltageKv !== undefined && props.voltageKv !== ''
            ? `${escapeHtml(String(props.voltageKv))} kV`
            : 'Unrated';
        const html = isPlant
          ? `<div style="min-width:210px">
              <div style="font-size:11px;color:#525E44;margin-bottom:2px;">${escapeHtml(String(props.fuelType || 'Power Plant'))} · ${escapeHtml(String(props.status || 'Operating'))}</div>
              <div style="font-weight:700;font-size:13px;color:#1C2314;margin-bottom:6px;">${escapeHtml(String(props.name || 'Facility'))}</div>
              <div style="display:flex;justify-content:space-between;font-size:12px;font-family:'JetBrains Mono',monospace;">
                <span>Capacity</span><strong>${capLabel}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;font-size:12px;font-family:'JetBrains Mono',monospace;">
                <span>Distance</span><strong>${escapeHtml(String(props.distanceKm))} km</strong>
              </div>
              <div style="font-size:11px;color:#525E44;margin-top:6px;">${escapeHtml(String(props.owner || ''))}</div>
            </div>`
          : `<div style="min-width:210px">
              <div style="font-size:11px;color:#525E44;margin-bottom:2px;">${escapeHtml(String(props.substationType || 'Substation'))}</div>
              <div style="font-weight:700;font-size:13px;color:#1C2314;margin-bottom:6px;">${escapeHtml(String(props.name || 'Substation'))}</div>
              <div style="display:flex;justify-content:space-between;font-size:12px;font-family:'JetBrains Mono',monospace;">
                <span>Voltage</span><strong>${voltLabel}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;font-size:12px;font-family:'JetBrains Mono',monospace;">
                <span>Distance</span><strong>${escapeHtml(String(props.distanceKm))} km</strong>
              </div>
              <div style="font-size:11px;color:#525E44;margin-top:6px;">${escapeHtml(String(props.operator || ''))}</div>
            </div>`;

        popupRef.current = new maplibregl.Popup({ offset: 12 })
          .setLngLat(coords)
          .setHTML(html)
          .addTo(map);
        return;
      }

      onSelectCoordinates({
        lat: Number(e.lngLat.lat.toFixed(6)),
        lon: Number(e.lngLat.lng.toFixed(6)),
      });
    });

    map.on('mouseenter', 'tg-plants-circles', () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'tg-plants-circles', () => {
      map.getCanvas().style.cursor = 'crosshair';
    });
    map.on('mouseenter', 'tg-substations-ring', () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'tg-substations-ring', () => {
      map.getCanvas().style.cursor = 'crosshair';
    });

    map.getCanvas().style.cursor = 'crosshair';

    return () => {
      popupRef.current?.remove();
      marker.remove();
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markerRef.current?.setLngLat([coordinates.lon, coordinates.lat]);
    map.flyTo({
      center: [coordinates.lon, coordinates.lat],
      zoom: Math.max(map.getZoom(), 7.2),
      duration: 750,
    });

    if (styleReadyRef.current) {
      syncLayers(map);
    }
  }, [coordinates, radiusKm, powerPlants, substations, showPlants, showSubstations, showRadius]);

  return (
    <div className="relative w-full h-full bg-[#ECEEE5] overflow-hidden">
      <div ref={containerRef} className="w-full h-full" />

      {/* Map Layer & Camera Controls (Top-Right) */}
      <div className="absolute top-3.5 right-3.5 z-10 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1 bg-[#FFFFFF]/95 backdrop-blur-xs border border-[#D4DACB] rounded-lg p-1 shadow-sm">
          <span className="px-2 text-[11px] font-medium text-[#525E44] inline-flex items-center gap-1 whitespace-nowrap">
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            Layers
          </span>
          <button
            type="button"
            aria-pressed={showPlants}
            onClick={() => setShowPlants((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showPlants ? 'bg-[#273317] text-white' : 'text-[#525E44] hover:bg-[#EFEFE8]'
            }`}
          >
            Plants
          </button>
          <button
            type="button"
            aria-pressed={showSubstations}
            onClick={() => setShowSubstations((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showSubstations ? 'bg-[#273317] text-white' : 'text-[#525E44] hover:bg-[#EFEFE8]'
            }`}
          >
            Substations
          </button>
          <button
            type="button"
            aria-pressed={showRadius}
            onClick={() => setShowRadius((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showRadius ? 'bg-[#273317] text-white' : 'text-[#525E44] hover:bg-[#EFEFE8]'
            }`}
          >
            Radius
          </button>
        </div>

        {onChangeRadiusKm && (
          <div
            role="group"
            aria-label="Search radius kilometers"
            className="flex items-center gap-1 bg-[#FFFFFF]/95 backdrop-blur-xs border border-[#D4DACB] rounded-lg p-1 shadow-sm"
          >
            <span className="px-2 text-[11px] font-medium text-[#525E44] whitespace-nowrap">
              Radius
            </span>
            {[25, 50, 120, 250].map((km) => (
              <button
                key={km}
                type="button"
                aria-pressed={radiusKm === km}
                onClick={() => onChangeRadiusKm(km)}
                className={`px-2 py-0.5 text-[11px] font-mono tabular-nums font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  radiusKm === km
                    ? 'bg-[#273317] text-white'
                    : 'text-[#525E44] hover:bg-[#EFEFE8] hover:text-[#1C2314]'
                }`}
              >
                {km}km
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-col bg-[#FFFFFF]/95 backdrop-blur-xs border border-[#D4DACB] rounded-lg overflow-hidden shadow-sm">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn({ duration: 250 })}
            aria-label="Zoom in map"
            className="p-2 text-[#1C2314] hover:bg-[#EFEFE8] border-b border-[#D4DACB] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut({ duration: 250 })}
            aria-label="Zoom out map"
            className="p-2 text-[#1C2314] hover:bg-[#EFEFE8] border-b border-[#D4DACB] transition-colors cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              mapRef.current?.flyTo({
                center: [coordinates.lon, coordinates.lat],
                zoom: 7.4,
                bearing: 0,
                pitch: 0,
                duration: 500,
              })
            }
            aria-label="Recenter map on pinned coordinate"
            className="p-2 text-[#1C2314] hover:bg-[#EFEFE8] transition-colors cursor-pointer"
          >
            <Compass className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Map Legend (Bottom-Left) */}
      <div className="absolute bottom-3.5 left-3.5 z-10 bg-[#FFFFFF]/95 backdrop-blur-xs border border-[#D4DACB] rounded-lg px-3 py-2 shadow-sm flex flex-wrap items-center gap-3 text-[11px] text-[#1C2314]">
        <span className="font-semibold text-[#525E44]">MapLibre GL Vector Map</span>
        <span aria-hidden="true" className="text-[#D4DACB]">|</span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full bg-[#B87314] border border-white" />
          Solar
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full bg-[#1F6878] border border-white" />
          Wind
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full bg-[#4C6429] border border-white" />
          Storage
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full bg-white border-2 border-[#273317]" />
          Substation
        </span>
        <span aria-hidden="true" className="hidden sm:inline text-[#D4DACB]">|</span>
        <span className="hidden sm:inline text-[#525E44]">
          {isLoading ? 'Syncing telemetry...' : 'Click anywhere to pin site'}
        </span>
      </div>
    </div>
  );
};
