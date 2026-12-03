import React, { useState } from 'react';
import { Check, Copy, Pencil, X } from 'lucide-react';
import type { Coordinates } from '../types/terragrid';

interface CoordinateHudProps {
  coordinates: Coordinates;
  hoverCoordinates: Coordinates | null;
  locationLabel?: string;
  onUpdateCoordinates: (coords: Coordinates) => void;
}

export const CoordinateHud: React.FC<CoordinateHudProps> = ({
  coordinates,
  hoverCoordinates,
  locationLabel,
  onUpdateCoordinates,
}) => {
  const [editing, setEditing] = useState(false);
  const [latInput, setLatInput] = useState('');
  const [lonInput, setLonInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const openEditor = () => {
    setLatInput(coordinates.lat.toFixed(6));
    setLonInput(coordinates.lon.toFixed(6));
    setErrorMsg(null);
    setEditing(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(latInput.trim());
    const lon = Number(lonInput.trim());
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setErrorMsg('Latitude must be between -90 and 90.');
      return;
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      setErrorMsg('Longitude must be between -180 and 180.');
      return;
    }
    setEditing(false);
    setErrorMsg(null);
    onUpdateCoordinates({ lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) });
  };

  const handleCopy = async () => {
    const text = `${coordinates.lat.toFixed(6)}, ${coordinates.lon.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <section
      aria-label="Coordinate HUD"
      className="w-[268px] bg-[#FFFFFF]/95 backdrop-blur-xs border border-[#D4DACB] rounded-xl p-3.5 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <h2 className="text-sm font-semibold text-[#1C2314] tracking-tight">
          Coordinate HUD
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleCopy}
            title="Copy coordinates"
            aria-label="Copy pinned coordinates"
            className="p-1.5 rounded-md text-[#525E44] hover:text-[#1C2314] hover:bg-[#EFEFE8] transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#3E5123]" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={editing ? () => setEditing(false) : openEditor}
            title={editing ? 'Cancel edit' : 'Enter coordinates'}
            aria-label={editing ? 'Cancel coordinate editing' : 'Edit pinned coordinates'}
            className="p-1.5 rounded-md text-[#525E44] hover:text-[#1C2314] hover:bg-[#EFEFE8] transition-colors cursor-pointer"
          >
            {editing ? <X className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {editing ? (
        <form onSubmit={handleSave} className="space-y-2">
          <div className="grid grid-cols-[36px_1fr] items-center gap-2 bg-[#F6F6F1] border border-[#D4DACB] rounded-lg px-2.5 py-1.5">
            <label htmlFor="hud-lat" className="text-xs font-mono text-[#525E44]">
              lat
            </label>
            <input
              id="hud-lat"
              type="text"
              value={latInput}
              onChange={(e) => setLatInput(e.target.value)}
              className="w-full text-right text-xs font-mono tabular-nums bg-transparent text-[#1C2314] focus:outline-none"
            />
            <label htmlFor="hud-lon" className="text-xs font-mono text-[#525E44]">
              lon
            </label>
            <input
              id="hud-lon"
              type="text"
              value={lonInput}
              onChange={(e) => setLonInput(e.target.value)}
              className="w-full text-right text-xs font-mono tabular-nums bg-transparent text-[#1C2314] focus:outline-none"
            />
          </div>
          {errorMsg && <p className="text-[11px] text-[#B9382C]">{errorMsg}</p>}
          <button
            type="submit"
            className="w-full py-1.5 px-3 text-xs font-medium text-white bg-[#273317] hover:bg-[#3E5123] rounded-md transition-colors cursor-pointer"
          >
            Jump to Coordinate
          </button>
        </form>
      ) : (
        <div className="bg-[#EFEFE8] border border-[#D4DACB] rounded-lg px-3 py-2 space-y-1">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="text-[#525E44]">lat</span>
            <span className="font-semibold text-[#1C2314]">
              {coordinates.lat.toFixed(6)}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="text-[#525E44]">lon</span>
            <span className="font-semibold text-[#1C2314]">
              {coordinates.lon.toFixed(6)}
            </span>
          </div>
        </div>
      )}

      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[#525E44]">
        <span className="truncate" title={locationLabel || 'Pinned Coordinate'}>
          {locationLabel ? locationLabel.split(',').slice(0, 2).join(',') : 'Pinned Sector'}
        </span>
        {hoverCoordinates && (
          <span className="font-mono tabular-nums shrink-0 text-[10px]">
            {hoverCoordinates.lat.toFixed(2)}, {hoverCoordinates.lon.toFixed(2)}
          </span>
        )}
      </div>
    </section>
  );
};
