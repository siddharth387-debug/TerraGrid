import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { EnrichedSpatialPayload } from '../types/terragrid';

interface SiteTelemetryStripProps {
  payload: EnrichedSpatialPayload | null;
  loading: boolean;
  onOpenResourceBreakdown: () => void;
}

export const SiteTelemetryStrip: React.FC<SiteTelemetryStripProps> = ({
  payload,
  loading,
  onOpenResourceBreakdown,
}) => {
  if (loading && !payload) {
    return (
      <div className="h-[116px] shrink-0 bg-[#FFFFFF] border-t border-[#D4DACB] px-5 py-3 grid grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((idx) => (
          <div key={idx} className="bg-[#EFEFE8] rounded-lg animate-pulse h-full" />
        ))}
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="h-[116px] shrink-0 bg-[#FFFFFF] border-t border-[#D4DACB] px-5 py-3 flex items-center justify-between text-sm text-[#525E44]">
        <span>Click any coordinate on the MapLibre GL vector map or search a hub to load external telemetry.</span>
      </div>
    );
  }

  const totalMw = payload.powerPlants.reduce((acc, p) => acc + (p.capacityMw ?? 0), 0);
  const ratedPlantsCount = payload.powerPlants.filter((p) => p.capacityMw !== null).length;
  const nearestSub = payload.substations[0];

  return (
    <section
      aria-label="Enriched Spatial Payload Summary"
      className="shrink-0 bg-[#FFFFFF] border-t border-[#D4DACB]"
    >
      {/* Clear Solar vs Wind Definition Strip */}
      {payload.nrelResource && (
        <div className="px-5 py-1.5 bg-[#F6F6F1] border-b border-[#EFEFE8] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-[#273317] whitespace-nowrap">
              Site Classification: {payload.nrelResource.primaryResource}
            </span>
            <span aria-hidden="true" className="text-[#D4DACB]">|</span>
            <span className="text-[#525E44] truncate">
              Solar: <strong className="text-[#B87314]">{payload.nrelResource.solarRating}</strong> ({payload.nasaPower?.annualGhiKwhM2Day.toFixed(2)} kWh/m²/d) · Wind:{' '}
              <strong className="text-[#1F6878]">{payload.nrelResource.windRating}</strong> ({payload.nasaPower?.annualWindSpeed50m.toFixed(1)} m/s @50m)
            </span>
          </div>
          <span className="text-[11px] text-[#525E44] whitespace-nowrap">
            High threshold: Solar &ge; 4.75 kWh/m²/d · Wind &ge; 6.8 m/s @80m (CF &ge; 28%)
          </span>
        </div>
      )}

      <div
        className={`px-5 py-3 grid grid-cols-2 lg:grid-cols-4 gap-4 items-stretch transition-opacity ${
          loading ? 'opacity-70' : 'opacity-100'
        }`}
      >
        {/* Card 1: NASA POWER Solar & Wind */}
        <div className="pr-3 border-r border-[#EFEFE8]">
          <div className="text-[11px] font-medium text-[#525E44] flex items-center justify-between gap-1">
            <span>NASA POWER Solar &amp; Wind</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {loading && <span className="text-[10px] text-[#3E5123]">Syncing</span>}
              {payload.nasaPower && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold uppercase ${
                    payload.nasaPower.dataQuality === 'live'
                      ? 'bg-[#EBF0E2] text-[#273317]'
                      : 'bg-[#FBF3E6] text-[#B87314]'
                  }`}
                >
                  {payload.nasaPower.dataQuality === 'live' ? 'Live' : 'Modeled'}
                </span>
              )}
            </div>
          </div>
          <div className="mt-1 flex items-baseline gap-3 font-mono tabular-nums">
            <div>
              <span className="text-xl font-bold text-[#1C2314]">
                {payload.nasaPower ? payload.nasaPower.annualGhiKwhM2Day.toFixed(2) : '—'}
              </span>
              <span className="text-[11px] text-[#525E44] ml-1">kWh/m²/d</span>
            </div>
            <div>
              <span className="text-xl font-bold text-[#1F6878]">
                {payload.nasaPower ? payload.nasaPower.annualWindSpeed50m.toFixed(1) : '—'}
              </span>
              <span className="text-[11px] text-[#525E44] ml-1">m/s</span>
            </div>
          </div>
          <p className="mt-1 text-[11px] text-[#525E44] truncate">
            {payload.nasaPower ? `Ambient ${payload.nasaPower.annualTempC}°C · 50m hub wind` : 'No climatology loaded'}
          </p>
        </div>

        {/* Card 2: NREL Resource Data */}
        <div className="pr-3 lg:border-r border-[#EFEFE8]">
          <div className="text-[11px] font-medium text-[#525E44] flex items-center justify-between gap-1">
            <span>NREL Resource Data</span>
            {payload.nrelResource && (
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold uppercase shrink-0 ${
                  payload.nrelResource.dataQuality === 'live'
                    ? 'bg-[#EBF0E2] text-[#273317]'
                    : 'bg-[#FBF3E6] text-[#B87314]'
                }`}
              >
                {payload.nrelResource.dataQuality === 'live'
                  ? payload.nrelResource.source.includes('PVWatts')
                    ? 'Live PVWatts'
                    : 'Live NSRDB'
                  : 'Modeled'}
              </span>
            )}
          </div>
          <div className="mt-1 flex items-baseline gap-3 font-mono tabular-nums">
            <div>
              <span className="text-xl font-bold text-[#B87314]">
                {payload.nrelResource ? `${payload.nrelResource.pvCapacityFactorPct}%` : '—'}
              </span>
              <span className="text-[11px] text-[#525E44] ml-1">PV CF</span>
            </div>
            <div>
              <span className="text-xl font-bold text-[#1F6878]">
                {payload.nrelResource ? `${payload.nrelResource.windCapacityFactorPct}%` : '—'}
              </span>
              <span className="text-[11px] text-[#525E44] ml-1">Wind CF</span>
            </div>
          </div>
          <p className="mt-1 text-[11px] text-[#525E44] truncate">
            {payload.nrelResource
              ? `${payload.nrelResource.solarResourceClass} · Tilt ${payload.nrelResource.optimalTiltDeg}°`
              : 'Pending NREL yield calculation'}
          </p>
        </div>

        {/* Card 3: Global Energy Monitor Plant DB */}
        <div className="pr-3 border-r border-[#EFEFE8]">
          <div className="text-[11px] font-medium text-[#525E44]">
            Global Energy Monitor Plant DB
          </div>
          <div className="mt-1 flex items-baseline gap-3 font-mono tabular-nums">
            <div>
              <span className="text-xl font-bold text-[#1C2314]">
                {payload.powerPlants.length}
              </span>
              <span className="text-[11px] text-[#525E44] ml-1">plants</span>
            </div>
            <div>
              <span className="text-xl font-bold text-[#3E5123]">
                {ratedPlantsCount > 0 ? totalMw.toLocaleString() : '—'}
              </span>
              <span className="text-[11px] text-[#525E44] ml-1">MW rated</span>
            </div>
          </div>
          <p className="mt-1 text-[11px] text-[#525E44] truncate">
            {payload.powerPlants[0]
              ? `Nearest: ${payload.powerPlants[0].name} (${payload.powerPlants[0].distanceKm} km)`
              : `No plants within ${payload.radiusKm} km`}
          </p>
        </div>

        {/* Card 4: Grid Substation Registry */}
        <div className="flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[#525E44]">
              Grid Substation Registry
            </span>
            <button
              type="button"
              onClick={onOpenResourceBreakdown}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3E5123] hover:text-[#1C2314] cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Full Report</span>
              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-1 flex items-baseline gap-3 font-mono tabular-nums">
            <div>
              <span className="text-xl font-bold text-[#1C2314]">
                {nearestSub && nearestSub.voltageKv !== null ? `${nearestSub.voltageKv}` : '—'}
              </span>
              <span className="text-[11px] text-[#525E44] ml-1">kV</span>
            </div>
            <div>
              <span className="text-xl font-bold text-[#1C2314]">
                {nearestSub ? `${nearestSub.distanceKm}` : '—'}
              </span>
              <span className="text-[11px] text-[#525E44] ml-1">km</span>
            </div>
          </div>
          <p className="mt-1 text-[11px] text-[#525E44] truncate">
            {nearestSub ? nearestSub.name : `0 substations within ${payload.radiusKm} km`}
          </p>
        </div>
      </div>
    </section>
  );
};
