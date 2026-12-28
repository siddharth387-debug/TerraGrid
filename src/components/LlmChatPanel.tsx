import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  History,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { readJsonSafe } from '../lib/http';
import type {
  AudienceMode,
  ChatMessage,
  ChatThread,
  Coordinates,
  EnrichedSpatialPayload,
  GeocodeResult,
} from '../types/terragrid';

interface LlmChatPanelProps {
  coordinates: Coordinates;
  hubs: GeocodeResult[];
  threads: ChatThread[];
  activeThreadId: string;
  audienceMode: AudienceMode;
  onChangeAudienceMode: (mode: AudienceMode) => void;
  onSelectThread: (id: string) => void;
  onCreateThread: () => void;
  onDeleteThread: (id: string) => void;
  onSendMessage: (text: string) => Promise<void>;
  onGeocodeSelect: (result: GeocodeResult) => void;
  onFocusPayload: (payload: EnrichedSpatialPayload) => void;
  isSending: boolean;
}

function normalizeDisplayLine(line: string): string {
  return line.replace(/\$((?:\\\$|[^$\n])+?)\$/g, (_match, inner: string) => {
    return inner
      .replace(/\\text\{([^}]*)\}/g, '$1')
      .replace(/\^\{\\circ\}|\^\\circ|\\circ/g, '°')
      .replace(/\^2/g, '²')
      .replace(/\^3/g, '³')
      .replace(/\\\$/g, '$')
      .replace(/\\([%])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  });
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = normalizeDisplayLine(text).split('\n');
  return (
    <div className="space-y-1.5 text-[13.5px] leading-relaxed text-[#1C2314]">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1" />;
        }

        if (/^[-*_]{3,}$/.test(trimmed)) {
          return <hr key={idx} className="border-t border-[#EFEFE8] my-1.5" />;
        }

        if (trimmed.startsWith('### ') || trimmed.startsWith('## ')) {
          const clean = trimmed.replace(/^#{2,3}\s+/, '');
          return (
            <h4 key={idx} className="font-semibold text-[#1C2314] text-sm pt-1">
              {renderInlineFormatted(clean)}
            </h4>
          );
        }

        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          const itemText = trimmed.slice(2);
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span aria-hidden="true" className="text-[#4C6429] mt-1.5 text-[8px]">
                ●
              </span>
              <span>{renderInlineFormatted(itemText)}</span>
            </div>
          );
        }

        const numMatch = trimmed.match(/^(\d+\.)\s+(.+)$/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5 pt-0.5">
              <span className="font-mono font-semibold text-[#3E5123] text-xs mt-0.5 shrink-0">
                {numMatch[1]}
              </span>
              <span className="font-medium text-[#1C2314]">{renderInlineFormatted(numMatch[2])}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInlineFormatted(trimmed)}</p>;
      })}
    </div>
  );
}

function renderInlineFormatted(line: string): React.ReactNode {
  const parts = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#1C2314]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-[#525E44]">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const SUGGESTED_PROMPTS = [
  'I am new to renewable energy — explain in simple terms whether this site is better for solar or wind, and what the numbers mean.',
  'Evaluate solar and wind viability at the pinned coordinate and list the nearest substations.',
  'What do GHI, capacity factor, and substations mean in solar & wind planning?',
  'Geocode Atacama Desert, Chile and compare its solar capacity factor against this site.',
];

export const LlmChatPanel: React.FC<LlmChatPanelProps> = ({
  coordinates,
  hubs,
  threads,
  activeThreadId,
  audienceMode,
  onChangeAudienceMode,
  onSelectThread,
  onCreateThread,
  onDeleteThread,
  onSendMessage,
  onGeocodeSelect,
  onFocusPayload,
  isSending,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [promptInput, setPromptInput] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];
  const messages: ChatMessage[] = activeThread?.messages || [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending]);

  const handleGeocodeSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(searchQuery.trim())}`);
      const data = await readJsonSafe<{ results?: GeocodeResult[]; error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Geocoding failed');
      }
      if (data.results && data.results.length > 0) {
        setSearchResults(data.results);
        if (data.results.length === 1) {
          onGeocodeSelect(data.results[0]);
          setSearchResults([]);
        }
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Unable to geocode location');
    } finally {
      setIsSearching(false);
    }
  };

  const handleSubmitChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = promptInput.trim();
    if (!trimmed || isSending) return;
    setPromptInput('');
    await onSendMessage(trimmed);
  };

  const toggleTrace = (msgId: string) => {
    setExpandedTraces((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const handleCopyMessage = async (msgId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(msgId);
      setTimeout(() => setCopiedMsgId((curr) => (curr === msgId ? null : curr)), 1600);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <aside
      aria-label="Geocoding Search and LLM Chat Interface"
      className="w-full md:w-[350px] lg:w-[410px] xl:w-[440px] h-[48vh] min-h-[280px] md:h-full shrink-0 bg-[#F6F6F1] border-b md:border-b-0 md:border-r border-[#D4DACB] flex flex-col overflow-hidden"
    >
      {/* Geocoding Service Search + Hub Jump Strip */}
      <div className="p-3.5 bg-[#FFFFFF] border-b border-[#D4DACB] space-y-2.5 shrink-0">
        <form onSubmit={handleGeocodeSearch} className="relative flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="w-3.5 h-3.5 text-[#525E44] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Geocode address, hub, or lat, lon..."
              aria-label="Geocode address or coordinates"
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#F6F6F1] border border-[#D4DACB] rounded-lg text-[#1C2314] placeholder:text-[#525E44]/70 focus:outline-none focus:border-[#3E5123]"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching}
            className="px-3 py-2 text-xs font-medium text-[#1C2314] bg-[#EFEFE8] hover:bg-[#E3E7DA] border border-[#D4DACB] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isSearching ? 'Locating...' : 'Locate'}
          </button>
        </form>

        {searchError && (
          <p className="text-[11px] text-[#B9382C]">{searchError}</p>
        )}

        {searchResults.length > 0 && (
          <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-lg divide-y divide-[#EFEFE8] max-h-40 overflow-y-auto">
            {searchResults.map((res, idx) => (
              <button
                key={`${res.lat}-${res.lon}-${idx}`}
                type="button"
                onClick={() => {
                  onGeocodeSelect(res);
                  setSearchResults([]);
                }}
                className="w-full text-left px-3 py-2 hover:bg-[#F6F6F1] flex items-start justify-between gap-2 cursor-pointer"
              >
                <span className="text-xs text-[#1C2314] line-clamp-1">{res.displayName}</span>
                <span className="text-[11px] font-mono tabular-nums text-[#525E44] shrink-0">
                  {res.lat.toFixed(2)}, {res.lon.toFixed(2)}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Quick Energy Hub Selector */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {hubs.slice(0, 5).map((hub) => {
            const isSelected =
              Math.abs(hub.lat - coordinates.lat) < 0.05 &&
              Math.abs(hub.lon - coordinates.lon) < 0.05;
            return (
              <button
                key={hub.name}
                type="button"
                onClick={() => onGeocodeSelect(hub)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-[#273317] text-white border-[#273317]'
                    : 'bg-[#F6F6F1] text-[#525E44] border-[#D4DACB] hover:text-[#1C2314] hover:bg-[#EFEFE8]'
                }`}
              >
                {hub.name.split(',')[0]}
              </button>
            );
          })}
        </div>
      </div>

      {/* LLM Chat Interface Header + Chat History Toggle */}
      <div className="px-3.5 py-2.5 bg-[#FFFFFF] border-b border-[#D4DACB] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#1C2314] bg-[#EFEFE8] hover:bg-[#E3E7DA] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-[#3E5123]" aria-hidden="true" />
            <span>Chat History</span>
            <span className="font-mono tabular-nums text-[11px] text-[#525E44]">
              ({threads.length})
            </span>
          </button>
          <span className="text-xs text-[#525E44] truncate">
            {activeThread?.title || 'Site Analysis'}
          </span>
        </div>

        <button
          type="button"
          onClick={onCreateThread}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#3E5123] hover:bg-[#EBF0E2] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>New Chat</span>
        </button>
      </div>

      {/* Audience Explanation Mode Switcher */}
      <div className="px-3.5 py-1.5 bg-[#F6F6F1] border-b border-[#D4DACB] flex items-center justify-between gap-2 shrink-0">
        <span className="text-[11px] text-[#525E44]">
          Response Style:{' '}
          <strong className="text-[#1C2314]">
            {audienceMode === 'beginner' ? 'Simple + Technical' : 'Engineer'}
          </strong>
        </span>
        <div
          role="group"
          aria-label="Response explanation mode"
          className="inline-flex items-center bg-[#FFFFFF] border border-[#D4DACB] rounded-md p-0.5"
        >
          <button
            type="button"
            aria-pressed={audienceMode === 'beginner'}
            onClick={() => onChangeAudienceMode('beginner')}
            className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
              audienceMode === 'beginner'
                ? 'bg-[#273317] text-white'
                : 'text-[#525E44] hover:text-[#1C2314]'
            }`}
          >
            Beginner
          </button>
          <button
            type="button"
            aria-pressed={audienceMode === 'engineer'}
            onClick={() => onChangeAudienceMode('engineer')}
            className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
              audienceMode === 'engineer'
                ? 'bg-[#273317] text-white'
                : 'text-[#525E44] hover:text-[#1C2314]'
            }`}
          >
            Engineer
          </button>
        </div>
      </div>

      {/* Collapsible Chat History Drawer */}
      {showHistory && (
        <div className="bg-[#FFFFFF] border-b border-[#D4DACB] max-h-48 overflow-y-auto divide-y divide-[#EFEFE8] shrink-0">
          {threads.map((thread) => (
            <div
              key={thread.id}
              className={`flex items-center justify-between gap-2 px-3.5 py-2.5 transition-colors ${
                thread.id === activeThreadId ? 'bg-[#EBF0E2]/70' : 'hover:bg-[#F6F6F1]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectThread(thread.id);
                  setShowHistory(false);
                }}
                className="flex-1 min-w-0 text-left flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#1C2314] truncate">{thread.title}</div>
                  <div className="text-[11px] text-[#525E44] font-mono tabular-nums">
                    {thread.coordinates.lat.toFixed(3)}, {thread.coordinates.lon.toFixed(3)} ·{' '}
                    {thread.messages.length} msgs
                  </div>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-[#525E44] shrink-0" />
              </button>
              {threads.length > 1 && (
                <button
                  type="button"
                  onClick={() => onDeleteThread(thread.id)}
                  aria-label={`Delete thread ${thread.title}`}
                  title="Delete chat"
                  className="p-1 text-[#525E44] hover:text-[#B9382C] hover:bg-[#EFEFE8] rounded transition-colors shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Conversation Stream */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {messages.length === 0 ? (
          <div className="space-y-3 py-2">
            <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-4 space-y-2">
              <h3 className="text-sm font-semibold text-[#1C2314]">
                TerraGrid Geospatial Orchestrator
              </h3>
              <p className="text-xs leading-relaxed text-[#525E44]">
                Say hi, ask about the pinned district or what the map shows, or explore solar, wind, power plants, and substations. In{' '}
                <strong className="text-[#1C2314]">Beginner</strong> mode, TerraGrid pairs live data with friendly, plain-English explanations.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[#525E44] px-1">
                Suggested Queries
              </div>
              {SUGGESTED_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => onSendMessage(sample)}
                  className="w-full text-left px-3 py-2.5 text-xs text-[#1C2314] bg-[#FFFFFF] hover:bg-[#EBF0E2]/60 border border-[#D4DACB] rounded-lg transition-colors cursor-pointer"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg, msgIdx) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[88%] bg-[#273317] text-white rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed">
                    {msg.content}
                  </div>
                </div>
              );
            }

            const tracesOpen = Boolean(expandedTraces[msg.id]);
            const prevUserMsg = [...messages.slice(0, msgIdx)]
              .reverse()
              .find((m) => m.role === 'user');

            return (
              <div key={msg.id} className="space-y-2">
                <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-3.5 space-y-2.5">
                  {msg.error ? (
                    <div className="space-y-2">
                      <div className="text-xs text-[#B9382C] leading-relaxed">
                        {msg.error}
                      </div>
                      {prevUserMsg && !isSending && (
                        <button
                          type="button"
                          onClick={() => onSendMessage(prevUserMsg.content)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#1C2314] bg-[#EFEFE8] hover:bg-[#E3E7DA] border border-[#D4DACB] rounded-md transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          <span>Retry Query</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {renderFormattedText(msg.content)}
                      <div className="flex justify-end pt-0.5">
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg.id, msg.content)}
                          aria-label="Copy response"
                          className="inline-flex items-center gap-1 text-[10px] font-medium text-[#525E44] hover:text-[#1C2314] px-1.5 py-0.5 rounded hover:bg-[#F6F6F1] transition-colors cursor-pointer"
                        >
                          {copiedMsgId === msg.id ? (
                            <>
                              <Check className="w-3 h-3 text-[#3E5123]" aria-hidden="true" />
                              <span className="text-[#3E5123]">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </>
                  )}

                  {/* Function Call / Orchestrator Trace Summary */}
                  {msg.toolTraces && msg.toolTraces.length > 0 && (
                    <div className="pt-2 border-t border-[#EFEFE8]">
                      <button
                        type="button"
                        onClick={() => toggleTrace(msg.id)}
                        className="flex items-center gap-1.5 text-[11px] font-medium text-[#525E44] hover:text-[#1C2314] cursor-pointer"
                      >
                        {tracesOpen ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {msg.toolTraces.length} external tool{' '}
                          {msg.toolTraces.length === 1 ? 'call' : 'calls'} executed
                        </span>
                      </button>

                      {tracesOpen && (
                        <div className="mt-2 space-y-1.5">
                          {msg.toolTraces.map((trace) => (
                            <div
                              key={trace.id}
                              className="bg-[#F6F6F1] border border-[#D4DACB] rounded-md px-2.5 py-1.5 text-[11px]"
                            >
                              <div className="flex items-center justify-between gap-2 font-medium text-[#1C2314]">
                                <span className="truncate">{trace.sourceName}</span>
                                <span className="font-mono tabular-nums text-[10px] text-[#525E44] shrink-0">
                                  {trace.cacheStatus} · {trace.durationMs}ms
                                </span>
                              </div>
                              <div className="text-[#525E44] mt-0.5 truncate">{trace.summary}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Enriched Spatial Payload Action */}
                  {msg.spatialPayload && (
                    <div className="pt-2 border-t border-[#EFEFE8] flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono tabular-nums text-[#525E44] truncate">
                        {msg.spatialPayload.coordinates.lat.toFixed(4)},{' '}
                        {msg.spatialPayload.coordinates.lon.toFixed(4)} ·{' '}
                        {msg.spatialPayload.powerPlants.length} plants ·{' '}
                        {msg.spatialPayload.substations.length} subs
                      </span>
                      <button
                        type="button"
                        onClick={() => onFocusPayload(msg.spatialPayload!)}
                        className="inline-flex items-center gap-1 font-semibold text-[#3E5123] hover:text-[#1C2314] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <MapPin className="w-3 h-3" aria-hidden="true" />
                        <span>Focus Map</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {isSending && (
          <div className="bg-[#FFFFFF] border border-[#D4DACB] rounded-xl p-3.5 text-xs text-[#525E44] flex items-center gap-2.5">
            <span className="inline-flex gap-1 shrink-0" aria-hidden="true">
              <span className="w-1.5 h-1.5 rounded-full bg-[#3E5123] animate-pulse" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#3E5123] animate-pulse [animation-delay:150ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#3E5123] animate-pulse [animation-delay:300ms]" />
            </span>
            <span>Querying NASA POWER, NREL PVWatts, GEM Plant DB, and Substation Registry...</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Chat Composer */}
      <form
        onSubmit={handleSubmitChat}
        className="p-3.5 bg-[#FFFFFF] border-t border-[#D4DACB] shrink-0"
      >
        <div className="flex items-center gap-2 bg-[#F6F6F1] border border-[#D4DACB] focus-within:border-[#3E5123] rounded-xl px-3 py-1.5">
          <input
            type="text"
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="Say hi, ask about this district, or any location..."
            aria-label="Ask TerraGrid AI"
            className="flex-1 bg-transparent py-1.5 text-xs text-[#1C2314] placeholder:text-[#525E44]/70 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isSending || !promptInput.trim()}
            aria-label="Send message"
            className="w-8 h-8 rounded-lg bg-[#273317] hover:bg-[#3E5123] disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </div>
      </form>
    </aside>
  );
};
