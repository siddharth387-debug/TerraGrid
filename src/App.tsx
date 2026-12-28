import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { CoordinateHud } from './components/CoordinateHud';
import { LlmChatPanel } from './components/LlmChatPanel';
import { MapLibreVectorMap } from './components/MapLibreVectorMap';
import { SiteTelemetryStrip } from './components/SiteTelemetryStrip';
import { type ActiveTab, TopBar } from './components/TopBar';
import { readJsonSafe } from './lib/http';

const ResourceDataView = lazy(() =>
  import('./components/ResourceDataView').then((m) => ({ default: m.ResourceDataView }))
);
const SpatialCacheView = lazy(() =>
  import('./components/SpatialCacheView').then((m) => ({ default: m.SpatialCacheView }))
);
const ArchitectureView = lazy(() =>
  import('./components/ArchitectureView').then((m) => ({ default: m.ArchitectureView }))
);
import type {
  AudienceMode,
  ChatMessage,
  ChatThread,
  Coordinates,
  EnrichedSpatialPayload,
  GeocodeResult,
  ToolTrace,
} from './types/terragrid';

const DEFAULT_COORDS: Coordinates = {
  lat: 35.011,
  lon: -117.328,
};

const STORAGE_KEY = 'terragrid_chat_threads_v2';
const AUDIENCE_STORAGE_KEY = 'terragrid_audience_mode_v1';

function createInitialThread(coords: Coordinates): ChatThread {
  return {
    id: `thread-${Date.now()}`,
    title: 'Mojave Solar Corridor Evaluation',
    coordinates: coords,
    updatedAt: new Date().toISOString(),
    messages: [],
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('workspace');
  const [coordinates, setCoordinates] = useState<Coordinates>(DEFAULT_COORDS);
  const [radiusKm, setRadiusKm] = useState<number>(120);
  const [hoverCoordinates, setHoverCoordinates] = useState<Coordinates | null>(null);
  const [hubs, setHubs] = useState<GeocodeResult[]>([]);
  const [spatialPayload, setSpatialPayload] = useState<EnrichedSpatialPayload | null>(null);
  const [loadingSpatial, setLoadingSpatial] = useState<boolean>(true);
  const [spatialError, setSpatialError] = useState<string | null>(null);

  const [threads, setThreads] = useState<ChatThread[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as ChatThread[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return [createInitialThread(DEFAULT_COORDS)];
  });

  const [activeThreadId, setActiveThreadId] = useState<string>(() => threads[0]?.id || '');
  const [audienceMode, setAudienceMode] = useState<AudienceMode>(() => {
    try {
      const saved = localStorage.getItem(AUDIENCE_STORAGE_KEY);
      if (saved === 'engineer' || saved === 'beginner') return saved;
    } catch {
      // Ignore storage read errors
    }
    return 'beginner';
  });
  const [isSendingChat, setIsSendingChat] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(AUDIENCE_STORAGE_KEY, audienceMode);
    } catch {
      // Ignore storage quota errors
    }
  }, [audienceMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(threads.slice(0, 15)));
    } catch {
      // Ignore storage quota errors
    }
  }, [threads]);

  const spatialAbortRef = useRef<AbortController | null>(null);

  const fetchSpatialIntel = useCallback(async (coords: Coordinates, radius: number) => {
    spatialAbortRef.current?.abort();
    const controller = new AbortController();
    spatialAbortRef.current = controller;

    setLoadingSpatial(true);
    setSpatialError(null);
    try {
      const res = await fetch(
        `/api/spatial-intel?lat=${coords.lat.toFixed(6)}&lon=${coords.lon.toFixed(6)}&radiusKm=${radius}`,
        { signal: controller.signal }
      );
      const data = await readJsonSafe<EnrichedSpatialPayload & { error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to fetch spatial intelligence');
      }
      if (!controller.signal.aborted) {
        setSpatialPayload(data);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setSpatialError(err instanceof Error ? err.message : 'Spatial query failed');
    } finally {
      if (spatialAbortRef.current === controller) {
        setLoadingSpatial(false);
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      spatialAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    fetch('/api/hubs')
      .then((r) => readJsonSafe<{ hubs?: GeocodeResult[] }>(r))
      .then((d) => {
        if (Array.isArray(d.hubs)) setHubs(d.hubs);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchSpatialIntel(coordinates, radiusKm);
  }, [coordinates, radiusKm, fetchSpatialIntel]);

  const handleSelectCoordinates = useCallback((coords: Coordinates) => {
    setCoordinates({
      lat: Number(coords.lat.toFixed(6)),
      lon: Number(coords.lon.toFixed(6)),
    });
  }, []);

  const handleGeocodeSelect = useCallback((result: GeocodeResult) => {
    const nextCoords = {
      lat: Number(result.lat.toFixed(6)),
      lon: Number(result.lon.toFixed(6)),
    };
    setCoordinates(nextCoords);
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThreadId && t.messages.length === 0
          ? { ...t, title: result.name, coordinates: nextCoords }
          : t
      )
    );
  }, [activeThreadId]);

  const handleCreateThread = () => {
    const fresh: ChatThread = {
      id: `thread-${Date.now()}`,
      title: spatialPayload?.locationLabel?.split(',')[0] || `Site ${coordinates.lat.toFixed(2)}, ${coordinates.lon.toFixed(2)}`,
      coordinates,
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
  };

  const handleSelectThread = useCallback(
    (threadId: string) => {
      setActiveThreadId(threadId);
      const selected = threads.find((t) => t.id === threadId);
      if (selected?.coordinates) {
        setCoordinates({
          lat: Number(selected.coordinates.lat.toFixed(6)),
          lon: Number(selected.coordinates.lon.toFixed(6)),
        });
      }
    },
    [threads]
  );

  const handleDeleteThread = useCallback(
    (threadId: string) => {
      setThreads((prev) => {
        if (prev.length <= 1) return prev;
        const remaining = prev.filter((t) => t.id !== threadId);
        if (activeThreadId === threadId && remaining[0]) {
          setActiveThreadId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeThreadId]
  );

  const handleFocusPayload = (payload: EnrichedSpatialPayload) => {
    setCoordinates(payload.coordinates);
    setRadiusKm(payload.radiusKm || 120);
    setSpatialPayload(payload);
    setActiveTab('workspace');
  };

  const handleSendMessage = async (text: string) => {
    const thread = threads.find((t) => t.id === activeThreadId) || threads[0];
    if (!thread) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    };

    const historyForApi = thread.messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setThreads((prev) =>
      prev.map((t) =>
        t.id === thread.id
          ? {
              ...t,
              title: t.messages.length === 0 ? text.slice(0, 42) : t.title,
              updatedAt: new Date().toISOString(),
              messages: [...t.messages, userMsg],
            }
          : t
      )
    );

    setIsSendingChat(true);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: historyForApi,
          activeCoordinates: coordinates,
          audienceMode,
        }),
      });
      const data = await readJsonSafe<{
        reply?: string;
        toolTraces?: ToolTrace[];
        spatialPayload?: EnrichedSpatialPayload;
        error?: string;
      }>(res);

      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'Unable to generate response from Gemini orchestrator.');
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.reply,
        timestamp: new Date().toISOString(),
        toolTraces: data.toolTraces,
        spatialPayload: data.spatialPayload,
      };

      setThreads((prev) =>
        prev.map((t) =>
          t.id === thread.id
            ? {
                ...t,
                coordinates: data.spatialPayload?.coordinates || t.coordinates,
                updatedAt: new Date().toISOString(),
                messages: [...t.messages, assistantMsg],
              }
            : t
        )
      );

      if (data.spatialPayload) {
        setCoordinates(data.spatialPayload.coordinates);
        if (data.spatialPayload.radiusKm) {
          setRadiusKm(data.spatialPayload.radiusKm);
        }
        const ranPlants = data.toolTraces?.some((t) => t.toolName === 'search_gem_power_plants');
        const ranSubs = data.toolTraces?.some((t) => t.toolName === 'query_grid_substations');
        // Merge directly when core tools ran, otherwise enrich remaining layers
        if (
          data.spatialPayload.nasaPower &&
          data.spatialPayload.nrelResource &&
          ranPlants &&
          ranSubs
        ) {
          setSpatialPayload(data.spatialPayload);
        } else {
          fetchSpatialIntel(data.spatialPayload.coordinates, data.spatialPayload.radiusKm || radiusKm);
        }
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Orchestrator request failed';
      const errorAssistantMsg: ChatMessage = {
        id: `e-${Date.now()}`,
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString(),
        error: errMsg,
      };
      setThreads((prev) =>
        prev.map((t) =>
          t.id === thread.id
            ? {
                ...t,
                updatedAt: new Date().toISOString(),
                messages: [...t.messages, errorAssistantMsg],
              }
            : t
        )
      );
    } finally {
      setIsSendingChat(false);
    }
  };

  const handleAnalyzeSite = () => {
    setActiveTab('workspace');
    fetchSpatialIntel(coordinates, radiusKm);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#F6F6F1] text-[#1C2314] overflow-hidden">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onAnalyzeSite={handleAnalyzeSite}
        isAnalyzing={loadingSpatial}
      />

      {/* Mobile View Switcher (keeps top bar clean and within 15% sticky budget) */}
      <div className="md:hidden shrink-0 bg-[#FFFFFF] border-b border-[#D4DACB] px-3 py-1.5 flex items-center gap-1 overflow-x-auto">
        {(
          [
            { id: 'workspace', label: 'Map Console' },
            { id: 'resources', label: 'Resource Data' },
            { id: 'cache', label: 'Spatial Cache' },
            { id: 'architecture', label: 'Architecture' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === item.id
                ? 'bg-[#273317] text-white'
                : 'text-[#525E44] hover:bg-[#EFEFE8]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <main className="flex-1 min-h-0 overflow-hidden">
        {activeTab === 'workspace' && (
          <div className="h-full flex flex-col md:flex-row overflow-hidden">
            {/* Left Column: Geocoding + LLM Chat Interface */}
            <LlmChatPanel
              coordinates={coordinates}
              hubs={hubs}
              threads={threads}
              activeThreadId={activeThreadId}
              audienceMode={audienceMode}
              onChangeAudienceMode={setAudienceMode}
              onSelectThread={handleSelectThread}
              onCreateThread={handleCreateThread}
              onDeleteThread={handleDeleteThread}
              onSendMessage={handleSendMessage}
              onGeocodeSelect={handleGeocodeSelect}
              onFocusPayload={handleFocusPayload}
              isSending={isSendingChat}
            />

            {/* Right Stage: MapLibre GL Vector Map + Coordinate HUD + Telemetry Strip */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
              <div className="relative flex-1 min-h-[320px]">
                <MapLibreVectorMap
                  coordinates={coordinates}
                  radiusKm={radiusKm}
                  powerPlants={spatialPayload?.powerPlants || []}
                  substations={spatialPayload?.substations || []}
                  isLoading={loadingSpatial}
                  onChangeRadiusKm={setRadiusKm}
                  onSelectCoordinates={handleSelectCoordinates}
                  onHoverCoordinates={setHoverCoordinates}
                />

                {/* Floating Coordinate HUD (Top-Left) */}
                <div className="absolute top-3.5 left-3.5 z-10">
                  <CoordinateHud
                    coordinates={coordinates}
                    hoverCoordinates={hoverCoordinates}
                    locationLabel={spatialPayload?.locationLabel}
                    onUpdateCoordinates={handleSelectCoordinates}
                  />
                </div>

                {spatialError && (
                  <div className="absolute bottom-14 right-3.5 z-10 bg-[#FFFFFF] border border-[#B9382C] text-[#B9382C] rounded-lg px-3 py-2 text-xs shadow-sm">
                    {spatialError}
                  </div>
                )}
              </div>

              <SiteTelemetryStrip
                payload={spatialPayload}
                loading={loadingSpatial}
                onOpenResourceBreakdown={() => setActiveTab('resources')}
              />
            </div>
          </div>
        )}

        {activeTab !== 'workspace' && (
          <Suspense
            fallback={
              <div className="h-full flex items-center justify-center bg-[#F6F6F1] text-xs text-[#525E44]">
                Loading module...
              </div>
            }
          >
            {activeTab === 'resources' && (
              <ResourceDataView
                payload={spatialPayload}
                loading={loadingSpatial}
                onJumpToMap={(coords) => {
                  handleSelectCoordinates(coords);
                  setActiveTab('workspace');
                }}
              />
            )}

            {activeTab === 'cache' && <SpatialCacheView />}

            {activeTab === 'architecture' && <ArchitectureView coordinates={coordinates} />}
          </Suspense>
        )}
      </main>
    </div>
  );
}
