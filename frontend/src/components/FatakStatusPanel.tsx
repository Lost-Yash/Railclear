import { useState } from 'react';
import { CheckCircle2, Clock, MapPin, ShieldAlert, X } from 'lucide-react';
import type { Crossing } from '../types';

interface FatakStatusPanelProps {
  open: boolean;
  crossings: Crossing[];
  onClose: () => void;
  onViewOnMap?: (crossing: Crossing) => void;
}

export type FatakBucket = 'open' | 'closed' | 'approaching' | 'unknown';

export function classifyFatak(c: Crossing): FatakBucket {
  const ver = c.status?.verified_status || 'Unverified';
  const pred = c.status?.predicted_status || 'Unknown';
  if (ver === 'Verified Closed' || pred === 'Expected Closure (Predicted)') return 'closed';
  if (pred === 'Train Approaching (Predicted)') return 'approaching';
  if (pred === 'Stale Data' || pred === 'Unknown') return 'unknown';
  return 'open';
}

export function getFatakCounts(crossings: Crossing[]) {
  const levelCrossings = crossings.filter((c) => c.crossing_type === 'level_crossing');
  const openList = levelCrossings.filter((c) => classifyFatak(c) === 'open');
  const closedList = levelCrossings.filter((c) => classifyFatak(c) === 'closed');
  const approachingList = levelCrossings.filter((c) => classifyFatak(c) === 'approaching');
  const unknownList = levelCrossings.filter((c) => classifyFatak(c) === 'unknown');
  return {
    total: levelCrossings.length,
    open: openList.length,
    closed: closedList.length,
    approaching: approachingList.length,
    unknown: unknownList.length,
    all: levelCrossings,
    openList,
    closedList,
    approachingList,
    unknownList,
  };
}

export function FatakStatusPanel({ open, crossings, onClose, onViewOnMap }: FatakStatusPanelProps) {
  const [filter, setFilter] = useState<'all' | FatakBucket>('open');

  if (!open) return null;

  const counts = getFatakCounts(crossings);
  const shownList =
    filter === 'all'
      ? counts.all
      : filter === 'open'
      ? counts.openList
      : filter === 'closed'
      ? counts.closedList
      : filter === 'approaching'
      ? counts.approachingList
      : counts.unknownList;

  return (
    <div
      className="fixed inset-0 z-[1300] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[82vh] bg-[#0B1220] border border-[#1E293B] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[#F8FAFC]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Railway crossing (fatak) live status"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-[#1E293B] flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold">Fatak (Crossing) Live Status</h2>
            <p className="text-xs text-[#94A3B8]">
              {counts.open} of {counts.total} railway crossings are currently open
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#101A2C] hover:bg-[#1E293B] border border-[#1E293B] flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Count Tiles (clickable filters) */}
        <div className="p-3 grid grid-cols-4 gap-2 border-b border-[#1E293B] bg-[#070B16]/60">
          {(
            [
              ['all', 'Total', counts.total, 'text-[#F8FAFC] border-[#1E293B]'],
              ['open', 'Open', counts.open, 'text-[#00D6A0] border-[#00D6A0]/40'],
              ['closed', 'Closed', counts.closed, 'text-[#FF4057] border-[#FF4057]/40'],
              ['approaching', 'Soon', counts.approaching, 'text-[#FFB020] border-[#FFB020]/40'],
            ] as const
          ).map(([key, label, value, colorCls]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`rounded-xl py-2 px-1 border text-center transition cursor-pointer ${
                filter === key ? `bg-[#101A2C] ${colorCls}` : 'bg-[#0B1220] border-[#1E293B] text-[#94A3B8]'
              }`}
            >
              <div className="text-lg font-bold leading-tight">{value}</div>
              <div className="text-[10px] font-semibold uppercase tracking-wider mt-0.5">{label}</div>
            </button>
          ))}
        </div>

        {/* Fatak List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {shownList.length === 0 ? (
            <div className="text-center py-8 text-xs text-[#94A3B8]">
              No railway crossings in this category right now.
            </div>
          ) : (
            shownList.map((c) => {
              const bucket = classifyFatak(c);
              const badge =
                bucket === 'open'
                  ? { label: 'OPEN', cls: 'bg-[#00D6A0]/15 text-[#00D6A0] border-[#00D6A0]/40', Icon: CheckCircle2 }
                  : bucket === 'closed'
                  ? { label: 'CLOSED', cls: 'bg-[#FF4057]/15 text-[#FF4057] border-[#FF4057]/40', Icon: ShieldAlert }
                  : bucket === 'approaching'
                  ? { label: 'CLOSING SOON', cls: 'bg-[#FFB020]/15 text-[#FFB020] border-[#FFB020]/40', Icon: Clock }
                  : { label: 'UNKNOWN', cls: 'bg-[#1E293B] text-[#94A3B8] border-[#334155]', Icon: MapPin };
              const StatusIcon = badge.Icon;

              return (
                <div
                  key={c.crossing_id}
                  className="rounded-xl bg-[#101A2C] border border-[#1E293B] p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#F8FAFC] truncate">{c.name}</span>
                    </div>
                    <div className="text-[11px] text-[#94A3B8] mt-0.5">
                      {c.crossing_id} • {c.adjacent_stations || 'Meerut Corridor'}
                    </div>
                    <div className="text-[10px] text-[#94A3B8] mt-1">
                      Predicted: <strong className="text-[#F8FAFC]">{c.status?.predicted_status || 'Unknown'}</strong> •
                      Verified: <strong className="text-[#F8FAFC]">{c.status?.verified_status || 'Unverified'}</strong>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${badge.cls}`}>
                      <StatusIcon className="w-3 h-3" />
                      {badge.label}
                    </span>
                    {onViewOnMap && (
                      <button
                        onClick={() => {
                          onViewOnMap(c);
                          onClose();
                        }}
                        className="text-[10px] font-medium text-[#299CFF] hover:underline cursor-pointer"
                      >
                        View on Map
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
