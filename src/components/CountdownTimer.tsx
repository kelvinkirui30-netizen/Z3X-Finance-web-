import { useEffect, useState } from 'react';
import { Clock, Lock } from 'lucide-react';
import { formatTimestampMs } from '../lib/format';

interface CountdownTimerProps {
  targetEpochMs: number;
  compact?: boolean;
}

function formatRemaining(ms: number): string {
  if (ms <= 0) return '00h 00m 00s';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

export function CountdownTimer({
  targetEpochMs,
  compact = false,
}: CountdownTimerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!targetEpochMs || targetEpochMs <= 0) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [targetEpochMs]);

  if (!targetEpochMs || targetEpochMs <= 0) {
    return (
      <span className="text-xs font-mono text-slate-500">No lock schedule</span>
    );
  }

  const remainingMs = targetEpochMs - nowMs;
  const expired = remainingMs <= 0;

  if (compact) {
    return (
      <div className="font-mono tabular-nums text-xs">
        <span className={expired ? 'text-red-400 font-semibold' : 'text-emerald-400'}>
          {expired ? 'Lock due now' : formatRemaining(remainingMs)}
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        {expired ? (
          <Lock className="w-4 h-4 text-red-400 shrink-0" />
        ) : (
          <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
        )}
        <span
          className={`font-mono tabular-nums text-lg font-semibold ${
            expired ? 'text-red-400' : 'text-emerald-400'
          }`}
        >
          {expired ? 'Auto-Lock Elapsed' : formatRemaining(remainingMs)}
        </span>
      </div>
      <div className="text-xs text-slate-400 font-mono tabular-nums">
        Offline lock timestamp: {formatTimestampMs(targetEpochMs)} (enforced on device without internet or SIM)
      </div>
    </div>
  );
}
