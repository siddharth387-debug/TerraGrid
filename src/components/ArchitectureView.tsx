import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Cpu,
  Database,
  Factory,
  MapPin,
  Play,
  RadioTower,
  SunMedium,
  Wind,
} from 'lucide-react';
import { readJsonSafe } from '../lib/http';
import type { Coordinates } from '../types/terragrid';

interface ArchitectureViewProps {
  coordinates: Coordinates;
}

interface ConnectorTestResult {
  connector: string;
  durationMs: number;
  summary: string;
}

export const ArchitectureView: React.FC<ArchitectureViewProps> = ({ coordinates }) => {
  const [testingId, setTestingId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, ConnectorTestResult>>({});
  const [testError, setTestError] = useState<string | null>(null);

  const runConnectorTest = async (connectorId: string) => {
    setTestingId(connectorId);
    setTestError(null);
    try {
      const res = await fetch('/api/connectors/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connector: connectorId,
          lat: coordinates.lat,
          lon: coordinates.lon,
        }),
      });
      const data = await readJsonSafe<{
        durationMs?: number;
        data?: unknown;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Connector test failed');
      }
      const preview = JSON.stringify(data.data).slice(0, 140);
      setResults((prev) => ({
        ...prev,
        [connectorId]: {
          connector: connectorId,
          durationMs: data.durationMs || 0,
          summary: preview + '...',
        },
      }));
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Test failed');
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F6F6F1]">
      <div className="max-w-6xl mx-auto p-6 space-y-6">
        <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#1C2314]">
              Live Connector Health &amp; Data Pipeline
            </h1>
            <p className="text-xs text-[#525E44] mt-1">
              Real-time diagnostic probe connecting MapLibre GL &amp; Gemini Chat to the Express API Gateway, Spatial Cache, and external energy datasets at{' '}
              <span className="font-mono tabular-nums text-[#1C2314]">
                {coordinates.lat.toFixed(4)}, {coordinates.lon.toFixed(4)}
              </span>
              .
            </p>
          </div>
          {testError && <span className="text-xs text-[#B9382C]">{testError}</span>}
        </div>

        {/* 3-Column Architecture Grid mirroring TerraGrid_AI___System_Architecture.jpg */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Column 1: USER BROWSER (CLIENT) */}
          <div className="space-y-3">
            <h2 className="text-xs font-bold tracking-wider uppercase text-[#1C2314] text-center">
              User Browser (Client)
            </h2>
            <div className="bg-[#FFFFFF] border border-[#556146] rounded-xl p-4 space-y-3">
              <div className="text-sm font-semibold text-[#1C2314] text-center">
                TerraGrid AI Web App
              </div>

              <div className="bg-[#F6F6F1] border border-[#D4DACB] rounded-lg p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#1C2314]">
                    MapLibre GL Vector Map
                  </span>
                  <MapPin className="w-4 h-4 text-[#3E5123]" aria-hidden="true" />
                </div>
                <p className="text-[11px] text-[#525E44]">
                  Interactive GeoJSON power plants, HV substations, 120 km radius overlay, and crosshair pin picker.
                </p>
              </div>

              <div className="bg-[#F6F6F1] border border-[#D4DACB] rounded-lg p-3 space-y-1.5">
                <div className="text-xs font-semibold text-[#1C2314]">Coordinate HUD</div>
                <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded px-2.5 py-1.5 font-mono tabular-nums text-[11px] space-y-0.5">
                  <div className="flex justify-between">
                    <span className="text-[#525E44]">lat</span>
                    <span className="text-[#1C2314]">{coordinates.lat.toFixed(6)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#525E44]">lon</span>
                    <span className="text-[#1C2314]">{coordinates.lon.toFixed(6)}</span>
                  </div>
                </div>
              </div>

              <div className="bg-[#F6F6F1] border border-[#D4DACB] rounded-lg p-3 space-y-1">
                <div className="text-xs font-semibold text-[#1C2314]">
                  LLM Chat Interface
                </div>
                <p className="text-[11px] text-[#525E44]">
                  Multi-thread chat history, tool invocation trace inspector, and enriched spatial payload cards.
                </p>
              </div>
            </div>
          </div>

          {/* Column 2: API GATEWAY & ORCHESTRATOR */}
          <div className="space-y-3">
            <h2 className="text-xs font-bold tracking-wider uppercase text-[#1C2314] text-center">
              API Gateway &amp; Orchestrator
            </h2>
            <div className="space-y-3">
              <div className="bg-[#FFFFFF] border border-[#556146] rounded-xl p-4 flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold text-[#1C2314]">API Gateway</div>
                  <div className="text-[11px] font-mono text-[#525E44]">
                    /api/chat · /api/spatial-intel · /api/geocode
                  </div>
                </div>
                <ArrowLeftRight className="w-4 h-4 text-[#3E5123]" aria-hidden="true" />
              </div>

              <div className="bg-[#FFFFFF] border border-[#556146] rounded-xl p-4 space-y-3">
                <div className="text-sm font-semibold text-[#1C2314] text-center">
                  Orchestration &amp; Logic
                </div>

                <div className="bg-[#F6F6F1] border border-[#D4DACB] rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1C2314]">
                      Geocoding Service
                    </span>
                    <button
                      type="button"
                      onClick={() => runConnectorTest('geocode')}
                      disabled={testingId === 'geocode'}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium bg-[#FFFFFF] hover:bg-[#EBF0E2] border border-[#D4DACB] rounded cursor-pointer"
                    >
                      <Play className="w-2.5 h-2.5" />
                      <span>{testingId === 'geocode' ? 'Running' : 'Test'}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-[#525E44]">
                    Transform addresses and hub names to WGS84 coordinates.
                  </p>
                  {results.geocode && (
                    <div className="text-[10px] font-mono text-[#3E5123] truncate">
                      {results.geocode.durationMs}ms · {results.geocode.summary}
                    </div>
                  )}
                </div>

                <div className="bg-[#F6F6F1] border border-[#D4DACB] rounded-lg p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1C2314]">
                      Gemini LLM with Function Calling
                    </span>
                    <Cpu className="w-4 h-4 text-[#273317]" aria-hidden="true" />
                  </div>
                  <p className="text-[11px] text-[#525E44]">
                    Server-side @google/genai orchestration across 6 spatial tools, single-turn pre-enrichment, and a 5-minute soft circuit breaker.
                  </p>
                </div>

                <div className="bg-[#F6F6F1] border border-[#D4DACB] rounded-lg p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1C2314]">
                      Spatial Cache
                    </span>
                    <Database className="w-4 h-4 text-[#B87314]" aria-hidden="true" />
                  </div>
                  <p className="text-[11px] text-[#525E44]">
                    In-memory grid-cell TTL cache storing NASA POWER, NREL, GEM, and Substation payloads.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Column 3: EXTERNAL DATA SOURCES */}
          <div className="space-y-3">
            <h2 className="text-xs font-bold tracking-wider uppercase text-[#1C2314] text-center">
              External Data Sources
            </h2>
            <div className="space-y-3">
              {[
                {
                  id: 'nasa_power',
                  title: 'NASA POWER Solar & Wind API',
                  subtitle: 'CERES & MERRA-2 solar GHI, clear-sky GHI, 50m wind speed, and ambient temperature.',
                  icon: <SunMedium className="w-4 h-4 text-[#B87314]" aria-hidden="true" />,
                },
                {
                  id: 'nrel',
                  title: 'NREL Resource Data',
                  subtitle: 'National Renewable Energy Laboratory PV/Wind capacity factors, yield, and LCOE.',
                  icon: <Wind className="w-4 h-4 text-[#1F6878]" aria-hidden="true" />,
                },
                {
                  id: 'gem',
                  title: 'Global Energy Monitor Plant DB',
                  subtitle: 'Global database of operating, construction, and announced power plants.',
                  icon: <Factory className="w-4 h-4 text-[#3E5123]" aria-hidden="true" />,
                },
                {
                  id: 'substations',
                  title: 'Grid Substation Registry',
                  subtitle: 'Transmission & generation step-up substations, kV ratings, and utility operators.',
                  icon: <RadioTower className="w-4 h-4 text-[#273317]" aria-hidden="true" />,
                },
              ].map((src) => {
                const res = results[src.id];
                return (
                  <div
                    key={src.id}
                    className="bg-[#FFFFFF] border border-[#556146] rounded-xl p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {src.icon}
                        <span className="text-xs font-semibold text-[#1C2314]">
                          {src.title}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => runConnectorTest(src.id)}
                        disabled={testingId === src.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#EFEFE8] hover:bg-[#E3E7DA] border border-[#D4DACB] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>{testingId === src.id ? 'Testing...' : 'Test'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-[#525E44] leading-relaxed">
                      {src.subtitle}
                    </p>
                    {res && (
                      <div className="bg-[#F6F6F1] border border-[#D4DACB] rounded-md px-2.5 py-1.5 text-[10px] font-mono text-[#3E5123] truncate">
                        {res.durationMs}ms · {res.summary}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
