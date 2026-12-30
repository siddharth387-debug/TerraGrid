import React from 'react';
import { Crosshair } from 'lucide-react';

export type ActiveTab = 'workspace' | 'resources' | 'status';

interface TopBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onAnalyzeSite: () => void;
  isAnalyzing: boolean;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'workspace', label: 'Map Console' },
  { id: 'resources', label: 'Resource Data' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  onAnalyzeSite,
  isAnalyzing,
}) => {
  const isStatusActive = activeTab === 'status';

  return (
    <header className="h-14 shrink-0 bg-[#FFFFFF] border-b border-[#D4DACB] px-6 flex items-center justify-between gap-8">
      {/* Zone 1: Single text element Brand Zone */}
      <button
        type="button"
        onClick={() => onSelectTab('workspace')}
        className="text-lg font-bold tracking-tight text-[#1C2314] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3E5123]"
      >
        TerraGrid AI
      </button>

      {/* Zone 2: Clean product-focused primary navigation */}
      <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-6">
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3E5123] ${
                isActive
                  ? 'text-[#1C2314]'
                  : 'text-[#525E44] hover:text-[#1C2314]'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-[#3E5123]"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Subtle System Status pill + primary action */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={() => onSelectTab('status')}
          title="Inspect live connector latency, failover health, and spatial cache"
          className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3E5123] ${
            isStatusActive
              ? 'bg-[#EBF0E2] border-[#3E5123] text-[#1C2314]'
              : 'bg-[#F6F6F1] hover:bg-[#EFEFE8] border-[#D4DACB] text-[#525E44] hover:text-[#1C2314]'
          }`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#3E5123]" aria-hidden="true" />
          <span>System Status</span>
        </button>

        <button
          type="button"
          onClick={onAnalyzeSite}
          disabled={isAnalyzing}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#273317] hover:bg-[#3E5123] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3E5123]"
        >
          <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{isAnalyzing ? 'Evaluating...' : 'Analyze Site'}</span>
        </button>
      </div>
    </header>
  );
};
