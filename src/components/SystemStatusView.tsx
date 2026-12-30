import React, { useState } from 'react';
import { Activity, Database } from 'lucide-react';
import { ArchitectureView } from './ArchitectureView';
import { SpatialCacheView } from './SpatialCacheView';
import type { Coordinates } from '../types/terragrid';

interface SystemStatusViewProps {
  coordinates: Coordinates;
}

export const SystemStatusView: React.FC<SystemStatusViewProps> = ({ coordinates }) => {
  const [section, setSection] = useState<'connectors' | 'cache'>('connectors');

  return (
    <div className="h-full flex flex-col bg-[#F6F6F1] overflow-hidden">
      <div className="shrink-0 bg-[#FFFFFF] border-b border-[#D4DACB] px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-block w-2 h-2 rounded-full bg-[#3E5123]" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#1C2314]">
            System Status &amp; Diagnostics
          </span>
          <span className="hidden sm:inline text-[11px] text-[#525E44]">
            · Live connector probes, soft circuit breaker routing &amp; spatial cache telemetry
          </span>
        </div>

        <div className="inline-flex items-center bg-[#EFEFE8] border border-[#D4DACB] rounded-lg p-0.5">
          <button
            type="button"
            onClick={() => setSection('connectors')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              section === 'connectors'
                ? 'bg-[#FFFFFF] text-[#1C2314] shadow-xs'
                : 'text-[#525E44] hover:text-[#1C2314]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Connectors &amp; Pipeline</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('cache')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              section === 'cache'
                ? 'bg-[#FFFFFF] text-[#1C2314] shadow-xs'
                : 'text-[#525E44] hover:text-[#1C2314]'
            }`}
          >
            <Database className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Spatial Cache</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        {section === 'connectors' ? (
          <ArchitectureView coordinates={coordinates} />
        ) : (
          <SpatialCacheView />
        )}
      </div>
    </div>
  );
};
