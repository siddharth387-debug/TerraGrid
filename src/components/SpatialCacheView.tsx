import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import { readJsonSafe } from '../lib/http';
import type { SpatialCacheStats } from '../types/terragrid';

export const SpatialCacheView: React.FC = () => {
  const [stats, setStats] = useState<SpatialCacheStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/cache');
      const data = await readJsonSafe<SpatialCacheStats & { error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load cache metrics');
      }
      setStats(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch cache stats');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const handleClear = async () => {
    setClearing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/cache', { method: 'DELETE' });
      const data = await readJsonSafe<{ stats?: SpatialCacheStats; error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to clear cache');
      }
      if (data.stats) {
        setStats(data.stats);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to clear cache');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F6F6F1]">
      <div className="max-w-5xl mx-auto p-6 space-y-6">
        <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#1C2314]">Spatial Cache Registry</h1>
            <p className="text-xs text-[#525E44] mt-1">
              Geohash-aligned server cache reducing redundant external API calls across NASA POWER, NREL, GEM, and Substation registries.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadStats}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1C2314] bg-[#EFEFE8] hover:bg-[#E3E7DA] border border-[#D4DACB] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleClear}
              disabled={clearing || !stats?.totalEntries}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#B9382C] hover:bg-[#9E2D23] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear Cache</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="bg-[#FFFFFF] border border-[#B9382C] text-[#B9382C] rounded-xl px-4 py-2.5 text-xs">
            {errorMsg}
          </div>
        )}

        {/* KPI Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-4">
            <div className="text-xs text-[#525E44]">Cached Grid Keys</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#1C2314]">
              {stats?.totalEntries ?? 0}
            </div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-4">
            <div className="text-xs text-[#525E44]">Cache Hits</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#3E5123]">
              {stats?.totalHits ?? 0}
            </div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-4">
            <div className="text-xs text-[#525E44]">Cache Misses</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#B87314]">
              {stats?.totalMisses ?? 0}
            </div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-4">
            <div className="text-xs text-[#525E44]">Hit Ratio</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#1C2314]">
              {stats?.hitRatePct ?? 0}%
            </div>
          </div>
        </div>

        {/* Entries Table */}
        <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#D4DACB]">
            <h2 className="text-sm font-semibold text-[#1C2314]">Cached Coordinate Payloads</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F6F6F1] border-b border-[#D4DACB] text-[#525E44]">
                  <th className="py-2.5 px-4 font-medium">Connector</th>
                  <th className="py-2.5 px-4 font-medium">Grid Cell</th>
                  <th className="py-2.5 px-4 font-medium">Summary</th>
                  <th className="py-2.5 px-4 font-medium text-right">Hits</th>
                  <th className="py-2.5 px-4 font-medium text-right">TTL (s)</th>
                  <th className="py-2.5 px-4 font-medium text-right">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFE8]">
                {!stats || stats.entries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#525E44]">
                      Spatial cache is currently empty. Query any site on the map or via chat to populate grid cells.
                    </td>
                  </tr>
                ) : (
                  stats.entries.map((entry) => (
                    <tr key={entry.key} className="hover:bg-[#F6F6F1]/70">
                      <td className="py-2.5 px-4 font-medium text-[#1C2314]">{entry.connector}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#525E44]">
                        {entry.gridCell}
                      </td>
                      <td className="py-2.5 px-4 text-[#525E44] max-w-xs truncate">
                        {entry.preview}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#3E5123]">
                        {entry.hits}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#525E44]">
                        {entry.ttlRemainingSec}s
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#525E44]">
                        {(entry.sizeBytes / 1024).toFixed(1)} KB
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
