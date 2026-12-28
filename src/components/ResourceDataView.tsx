import React, { useMemo, useState } from 'react';
import { Download, MapPin, Printer, Search } from 'lucide-react';
import type {
  Coordinates,
  EnrichedSpatialPayload,
  MonthlyClimatology,
} from '../types/terragrid';

interface ResourceDataViewProps {
  payload: EnrichedSpatialPayload | null;
  loading: boolean;
  onJumpToMap: (coords: Coordinates) => void;
}

export const ResourceDataView: React.FC<ResourceDataViewProps> = ({
  payload,
  loading,
  onJumpToMap,
}) => {
  const [fuelFilter, setFuelFilter] = useState<string>('All');
  const [plantQuery, setPlantQuery] = useState('');
  const [minVoltageKv, setMinVoltageKv] = useState<number>(0);
  const [hoverMonthIdx, setHoverMonthIdx] = useState<number | null>(null);
  const [plantSizeMw, setPlantSizeMw] = useState<number>(50);

  const fuelOptions = ['All', 'Solar', 'Wind', 'Storage', 'Natural Gas', 'Hydro', 'Nuclear', 'Coal'];

  const filteredPlants = useMemo(() => {
    if (!payload) return [];
    return payload.powerPlants.filter((p) => {
      const matchesFuel = fuelFilter === 'All' || p.fuelType === fuelFilter;
      const q = plantQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.owner || '').toLowerCase().includes(q);
      return matchesFuel && matchesQuery;
    });
  }, [payload, fuelFilter, plantQuery]);

  const filteredSubstations = useMemo(() => {
    if (!payload) return [];
    return payload.substations.filter((s) =>
      minVoltageKv <= 0 ? true : s.voltageKv !== null && s.voltageKv >= minVoltageKv
    );
  }, [payload, minVoltageKv]);

  const handleExportCsv = () => {
    if (!payload) return;
    const rows: string[] = [
      'Section,Name,MetricA,MetricB,Latitude,Longitude,DistanceKm,Source',
    ];
    for (const p of payload.powerPlants) {
      const cap = p.capacityMw !== null ? `${p.capacityMw} MW` : 'Unrated';
      rows.push(
        `PowerPlant,"${p.name.replaceAll('"', '""')}",${p.fuelType},${cap},${p.lat},${p.lon},${p.distanceKm},"${p.source}"`
      );
    }
    for (const s of payload.substations) {
      const volt = s.voltageKv !== null ? `${s.voltageKv} kV` : 'Unrated';
      rows.push(
        `Substation,"${s.name.replaceAll('"', '""')}",${s.substationType},${volt},${s.lat},${s.lon},${s.distanceKm},"${s.source}"`
      );
    }
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `terragrid-${payload.coordinates.lat.toFixed(3)}_${payload.coordinates.lon.toFixed(3)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !payload) {
    return (
      <div className="max-w-6xl mx-auto p-6 space-y-4">
        <div className="h-24 bg-[#FFFFFF] border border-[#D4DACB] rounded-xl animate-pulse" />
        <div className="h-72 bg-[#FFFFFF] border border-[#D4DACB] rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="max-w-4xl mx-auto p-10 text-center space-y-3">
        <h2 className="text-xl font-semibold text-[#1C2314]">No Site Selected</h2>
        <p className="text-sm text-[#525E44]">
          Select a coordinate on the MapLibre GL Vector Map to load NASA POWER climatology, NREL capacity factors, and regional grid assets.
        </p>
      </div>
    );
  }

  const monthly: MonthlyClimatology[] = payload.nasaPower?.monthly || [];
  const maxGhi = Math.max(8, ...monthly.map((m) => m.clearSkyKwhM2Day));
  const maxWind = Math.max(12, ...monthly.map((m) => m.windSpeed50m));

  const chartW = 720;
  const chartH = 220;
  const padL = 44;
  const padR = 44;
  const padT = 18;
  const padB = 30;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const getX = (i: number) => padL + (i / Math.max(1, monthly.length - 1)) * plotW;
  const getGhiY = (v: number) => padT + plotH - (v / maxGhi) * plotH;
  const getWindY = (v: number) => padT + plotH - (v / maxWind) * plotH;

  const ghiPath = monthly
    .map((m, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getGhiY(m.ghiKwhM2Day).toFixed(1)}`)
    .join(' ');
  const clearPath = monthly
    .map((m, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getGhiY(m.clearSkyKwhM2Day).toFixed(1)}`)
    .join(' ');
  const windPath = monthly
    .map((m, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getWindY(m.windSpeed50m).toFixed(1)}`)
    .join(' ');

  const hoveredMonth = hoverMonthIdx !== null ? monthly[hoverMonthIdx] : null;

  return (
    <div className="h-full overflow-y-auto bg-[#F6F6F1]">
      <div className="max-w-6xl mx-auto p-6 space-y-6">
        {/* Header Summary */}
        <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-mono tabular-nums text-[#525E44]">
              {payload.coordinates.lat.toFixed(6)}, {payload.coordinates.lon.toFixed(6)} · Radius{' '}
              {payload.radiusKm} km
            </div>
            <h1 className="text-xl font-bold text-[#1C2314]">
              {payload.locationLabel || 'Site Resource & Infrastructure Report'}
            </h1>
          </div>
          <div className="flex items-center gap-2 shrink-0 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1C2314] bg-[#FFFFFF] hover:bg-[#EFEFE8] border border-[#D4DACB] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print Report</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1C2314] bg-[#EFEFE8] hover:bg-[#E3E7DA] border border-[#D4DACB] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Renewable Resource Classification & Definition */}
        {payload.nrelResource && (
          <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="space-y-1">
              <div className="text-xs font-medium text-[#525E44]">Site Verdict</div>
              <div className="text-lg font-bold text-[#273317]">
                {payload.nrelResource.primaryResource}
              </div>
              <p className="text-xs text-[#525E44] leading-relaxed">
                {payload.nrelResource.verdictSummary}
              </p>
            </div>
            <div className="space-y-1 border-t md:border-t-0 md:border-l border-[#EFEFE8] pt-3 md:pt-0 md:pl-5">
              <div className="text-xs font-medium text-[#525E44]">How Solar Potential is Defined</div>
              <div className="text-sm font-semibold text-[#B87314]">
                {payload.nrelResource.solarRating} Solar ({payload.nasaPower?.annualGhiKwhM2Day.toFixed(2)} kWh/m²/d · {payload.nrelResource.pvCapacityFactorPct}% PV CF)
              </div>
              <p className="text-xs text-[#525E44] leading-relaxed">
                High &ge; 4.75 kWh/m²/day (PV CF &ge; 20%), Moderate 3.75–4.74 kWh/m²/day, Low &lt; 3.75 kWh/m²/day.
              </p>
            </div>
            <div className="space-y-1 border-t md:border-t-0 md:border-l border-[#EFEFE8] pt-3 md:pt-0 md:pl-5">
              <div className="text-xs font-medium text-[#525E44]">How Wind Potential is Defined</div>
              <div className="text-sm font-semibold text-[#1F6878]">
                {payload.nrelResource.windRating} Wind ({payload.nasaPower?.annualWindSpeed50m.toFixed(1)} m/s @50m · {payload.nrelResource.windCapacityFactorPct}% Wind CF)
              </div>
              <p className="text-xs text-[#525E44] leading-relaxed">
                Extrapolated to 80m hub height (alpha 0.14): High &ge; 6.8 m/s (Wind CF &ge; 28%), Moderate 5.5–6.7 m/s (Wind CF &ge; 18%), Low &lt; 5.5 m/s.
              </p>
            </div>
          </div>
        )}

        {/* Pre-Feasibility & Data Provenance Notice */}
        <div className="bg-[#EFEFE8] border border-[#D4DACB] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#525E44]">
          <span>
            <strong className="text-[#1C2314]">Pre-Feasibility Screening Disclaimer:</strong> Yield, capacity factor, and LCOE outputs are preliminary screening estimates and do not replace statutory DPRs, CEA/CTUIL interconnection studies, or bankable site measurements.
          </span>
          <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
            {payload.nasaPower && (
              <span
                className={`px-2 py-0.5 rounded font-semibold uppercase ${
                  payload.nasaPower.dataQuality === 'live'
                    ? 'bg-[#FFFFFF] text-[#273317] border border-[#D4DACB]'
                    : 'bg-[#FBF3E6] text-[#B87314] border border-[#E5C99B]'
                }`}
              >
                NASA POWER: {payload.nasaPower.dataQuality}
              </span>
            )}
            {payload.nrelResource && (
              <span
                className={`px-2 py-0.5 rounded font-semibold uppercase ${
                  payload.nrelResource.dataQuality === 'live'
                    ? 'bg-[#FFFFFF] text-[#273317] border border-[#D4DACB]'
                    : 'bg-[#FBF3E6] text-[#B87314] border border-[#E5C99B]'
                }`}
              >
                NREL: {payload.nrelResource.dataQuality}
              </span>
            )}
          </div>
        </div>

        {/* NASA POWER Climatology + NREL Yield Split */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
          <div className="lg:col-span-2 bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-5 flex flex-col justify-between">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div>
                <h2 className="text-base font-semibold text-[#1C2314]">
                  NASA POWER Monthly Solar &amp; Wind Climatology
                </h2>
                <p className="text-xs text-[#525E44]">
                  {payload.nasaPower?.source}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-[#525E44]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#B87314]" />
                  All-Sky GHI (kWh/m²/d)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#1F6878]" />
                  Wind 50m (m/s)
                </span>
              </div>
            </div>

            {monthly.length > 0 && (
              <div className="relative">
                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  className="w-full h-56 select-none"
                  onMouseLeave={() => setHoverMonthIdx(null)}
                >
                  {[0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = padT + plotH * (1 - frac);
                    return (
                      <g key={frac}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={chartW - padR}
                          y2={y}
                          stroke="#EFEFE8"
                          strokeWidth="1"
                        />
                        <text
                          x={padL - 8}
                          y={y + 3}
                          textAnchor="end"
                          fontSize="10"
                          fill="#B87314"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {(maxGhi * frac).toFixed(1)}
                        </text>
                        <text
                          x={chartW - padR + 8}
                          y={y + 3}
                          textAnchor="start"
                          fontSize="10"
                          fill="#1F6878"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {(maxWind * frac).toFixed(1)}
                        </text>
                      </g>
                    );
                  })}

                  <path d={clearPath} fill="none" stroke="#B87314" strokeOpacity="0.35" strokeDasharray="4 4" strokeWidth="1.5" />
                  <path d={ghiPath} fill="none" stroke="#B87314" strokeWidth="2.5" />
                  <path d={windPath} fill="none" stroke="#1F6878" strokeWidth="2.5" />

                  {hoverMonthIdx !== null && (
                    <line
                      x1={getX(hoverMonthIdx)}
                      y1={padT}
                      x2={getX(hoverMonthIdx)}
                      y2={padT + plotH}
                      stroke="#3E5123"
                      strokeDasharray="3 3"
                      strokeWidth="1"
                    />
                  )}

                  {monthly.map((m, i) => (
                    <g key={m.month}>
                      <circle
                        cx={getX(i)}
                        cy={getGhiY(m.ghiKwhM2Day)}
                        r={hoverMonthIdx === i ? 5 : 3}
                        fill="#B87314"
                      />
                      <circle
                        cx={getX(i)}
                        cy={getWindY(m.windSpeed50m)}
                        r={hoverMonthIdx === i ? 5 : 3}
                        fill="#1F6878"
                      />
                      <text
                        x={getX(i)}
                        y={chartH - 8}
                        textAnchor="middle"
                        fontSize="10"
                        fill="#525E44"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {m.month}
                      </text>
                      <rect
                        x={getX(i) - plotW / 24}
                        y={padT}
                        width={plotW / 12}
                        height={plotH + 20}
                        fill="transparent"
                        onMouseEnter={() => setHoverMonthIdx(i)}
                      />
                    </g>
                  ))}
                </svg>

                {hoveredMonth && (
                  <div className="mt-2 bg-[#F6F6F1] border border-[#D4DACB] rounded-lg px-3 py-1.5 flex flex-wrap items-center justify-between gap-4 text-xs font-mono tabular-nums">
                    <span className="font-semibold text-[#1C2314]">{hoveredMonth.month}</span>
                    <span className="text-[#B87314]">
                      GHI {hoveredMonth.ghiKwhM2Day} kWh/m²/d (Clear {hoveredMonth.clearSkyKwhM2Day})
                    </span>
                    <span className="text-[#1F6878]">
                      Wind 50m {hoveredMonth.windSpeed50m} m/s (10m {hoveredMonth.windSpeed10m} m/s)
                    </span>
                    <span className="text-[#525E44]">Temp {hoveredMonth.tempC}°C</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* NREL Resource Assessment Card */}
          <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-5 flex flex-col justify-between space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#1C2314]">
                NREL Resource Assessment
              </h2>
              <p className="text-xs text-[#525E44] mt-0.5">
                {payload.nrelResource?.source}
              </p>
            </div>

            {payload.nrelResource && (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between py-2 border-b border-[#EFEFE8]">
                  <span className="text-[#525E44]">Solar Resource Class</span>
                  <span className="font-semibold text-[#1C2314]">
                    {payload.nrelResource.solarResourceClass}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-[#EFEFE8]">
                  <span className="text-[#525E44]">Wind Resource Class</span>
                  <span className="font-semibold text-[#1C2314]">
                    {payload.nrelResource.windResourceClass}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-[#EFEFE8]">
                  <span className="text-[#525E44]">Solar PV Capacity Factor</span>
                  <span className="font-mono tabular-nums font-bold text-[#B87314]">
                    {payload.nrelResource.pvCapacityFactorPct}% ({payload.nrelResource.estimatedPvYieldMwhPerMw} MWh/MW)
                  </span>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-[#EFEFE8]">
                  <span className="text-[#525E44]">Wind Capacity Factor</span>
                  <span className="font-mono tabular-nums font-bold text-[#1F6878]">
                    {payload.nrelResource.windCapacityFactorPct}% ({payload.nrelResource.estimatedWindYieldMwhPerMw} MWh/MW)
                  </span>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-[#EFEFE8]">
                  <span className="text-[#525E44]">Optimal Fixed Tilt</span>
                  <span className="font-mono tabular-nums font-semibold text-[#1C2314]">
                    {payload.nrelResource.optimalTiltDeg}°
                  </span>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-[#EFEFE8]">
                  <span className="text-[#525E44]">Estimated LCOE (Solar / Wind)</span>
                  <span className="font-mono tabular-nums font-semibold text-[#1C2314]">
                    ${payload.nrelResource.estimatedSolarLcoeUsdMwh} / ${payload.nrelResource.estimatedWindLcoeUsdMwh} MWh
                  </span>
                </div>

                {/* Quick Plant Output Estimator */}
                <div className="pt-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#525E44]">
                      Annual Output Estimator
                    </span>
                    <div className="inline-flex items-center gap-1 bg-[#F6F6F1] border border-[#D4DACB] rounded-md p-0.5 no-print">
                      {[1, 10, 50, 100].map((mw) => (
                        <button
                          key={mw}
                          type="button"
                          onClick={() => setPlantSizeMw(mw)}
                          className={`px-1.5 py-0.5 text-[10px] font-mono rounded transition-colors cursor-pointer ${
                            plantSizeMw === mw
                              ? 'bg-[#273317] text-white'
                              : 'text-[#525E44] hover:text-[#1C2314]'
                          }`}
                        >
                          {mw}MW
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="bg-[#F6F6F1] border border-[#D4DACB] rounded-lg px-3 py-2 grid grid-cols-2 gap-2 font-mono tabular-nums">
                    <div>
                      <div className="text-[10px] text-[#525E44]">Solar ({plantSizeMw} MW)</div>
                      <div className="text-xs font-bold text-[#B87314]">
                        {(payload.nrelResource.estimatedPvYieldMwhPerMw * plantSizeMw).toLocaleString()} MWh/yr
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#525E44]">Wind ({plantSizeMw} MW)</div>
                      <div className="text-xs font-bold text-[#1F6878]">
                        {(payload.nrelResource.estimatedWindYieldMwhPerMw * plantSizeMw).toLocaleString()} MWh/yr
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Global Energy Monitor Plant DB Table */}
        <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#D4DACB] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#1C2314]">
                Global Energy Monitor Plant DB
              </h2>
              <p className="text-xs text-[#525E44]">
                {filteredPlants.length} generation facilities within {payload.radiusKm} km
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#525E44] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={plantQuery}
                  onChange={(e) => setPlantQuery(e.target.value)}
                  placeholder="Filter plant or owner..."
                  className="pl-8 pr-3 py-1.5 text-xs bg-[#F6F6F1] border border-[#D4DACB] rounded-lg focus:outline-none focus:border-[#3E5123]"
                />
              </div>
              <div className="flex items-center gap-1 bg-[#F6F6F1] border border-[#D4DACB] p-0.5 rounded-lg overflow-x-auto">
                {fuelOptions.map((fuel) => (
                  <button
                    key={fuel}
                    type="button"
                    onClick={() => setFuelFilter(fuel)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      fuelFilter === fuel
                        ? 'bg-[#FFFFFF] text-[#1C2314] shadow-xs'
                        : 'text-[#525E44] hover:text-[#1C2314]'
                    }`}
                  >
                    {fuel}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F6F6F1] border-b border-[#D4DACB] text-[#525E44]">
                  <th className="py-2.5 px-4 font-medium">Facility</th>
                  <th className="py-2.5 px-4 font-medium">Fuel</th>
                  <th className="py-2.5 px-4 font-medium text-right">Capacity (MW)</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Owner / Operator</th>
                  <th className="py-2.5 px-4 font-medium text-right">Distance</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFE8]">
                {filteredPlants.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#525E44]">
                      No power plants match the current filter within {payload.radiusKm} km.
                    </td>
                  </tr>
                ) : (
                  filteredPlants.map((plant) => (
                    <tr key={plant.id} className="hover:bg-[#F6F6F1]/70">
                      <td className="py-2.5 px-4 font-medium text-[#1C2314]">{plant.name}</td>
                      <td className="py-2.5 px-4 text-[#525E44]">{plant.fuelType}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#1C2314]">
                        {plant.capacityMw !== null ? plant.capacityMw.toLocaleString() : 'Unrated'}
                      </td>
                      <td className="py-2.5 px-4 text-[#525E44]">{plant.status}</td>
                      <td className="py-2.5 px-4 text-[#525E44]">{plant.owner || '—'}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#525E44]">
                        {plant.distanceKm} km
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onJumpToMap({ lat: plant.lat, lon: plant.lon })}
                          className="inline-flex items-center gap-1 text-[#3E5123] hover:text-[#1C2314] font-medium cursor-pointer"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>Map</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Grid Substation Registry Table */}
        <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#D4DACB] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#1C2314]">
                Grid Substation Registry
              </h2>
              <p className="text-xs text-[#525E44]">
                {filteredSubstations.length} substations with transmission/interconnection telemetry
              </p>
            </div>
            <div className="flex items-center gap-1 bg-[#F6F6F1] border border-[#D4DACB] p-0.5 rounded-lg">
              {[0, 115, 230, 345].map((kv) => (
                <button
                  key={kv}
                  type="button"
                  onClick={() => setMinVoltageKv(kv)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    minVoltageKv === kv
                      ? 'bg-[#FFFFFF] text-[#1C2314] shadow-xs'
                      : 'text-[#525E44] hover:text-[#1C2314]'
                  }`}
                >
                  {kv === 0 ? 'All Voltages' : `${kv}+ kV`}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F6F6F1] border-b border-[#D4DACB] text-[#525E44]">
                  <th className="py-2.5 px-4 font-medium">Substation</th>
                  <th className="py-2.5 px-4 font-medium">Class</th>
                  <th className="py-2.5 px-4 font-medium text-right">Voltage (kV)</th>
                  <th className="py-2.5 px-4 font-medium">Operator</th>
                  <th className="py-2.5 px-4 font-medium text-right">Distance</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFE8]">
                {filteredSubstations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#525E44]">
                      No substations found matching minimum voltage {minVoltageKv} kV.
                    </td>
                  </tr>
                ) : (
                  filteredSubstations.map((sub) => (
                    <tr key={sub.id} className="hover:bg-[#F6F6F1]/70">
                      <td className="py-2.5 px-4 font-medium text-[#1C2314]">{sub.name}</td>
                      <td className="py-2.5 px-4 text-[#525E44]">{sub.substationType}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#273317]">
                        {sub.voltageKv !== null ? sub.voltageKv : 'Unrated'}
                      </td>
                      <td className="py-2.5 px-4 text-[#525E44]">{sub.operator}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#525E44]">
                        {sub.distanceKm} km
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onJumpToMap({ lat: sub.lat, lon: sub.lon })}
                          className="inline-flex items-center gap-1 text-[#3E5123] hover:text-[#1C2314] font-medium cursor-pointer"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>Map</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
