import { FIELD_LIMITS } from '../types/z3x';

export function formatKES(cents: number): string {
  const safeCents = Number.isFinite(cents) ? cents : 0;
  const kes = safeCents / 100;
  return `KES ${kes.toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatKESCompact(cents: number): string {
  const safeCents = Number.isFinite(cents) ? cents : 0;
  const kes = safeCents / 100;
  return `KES ${kes.toLocaleString('en-KE', {
    maximumFractionDigits: 0,
  })}`;
}

export function kesToCents(input: string | number): number {
  const numeric = typeof input === 'number' ? input : Number.parseFloat(input);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return 0;
  }
  return Math.min(FIELD_LIMITS.MAX_CENTS, Math.round(numeric * 100));
}

export function formatTimestampMs(epochMs?: number | null): string {
  if (!epochMs || epochMs <= 0) {
    return 'Never';
  }
  return new Date(epochMs).toLocaleString('en-KE', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRelativeAge(epochMs?: number | null): string {
  if (!epochMs || epochMs <= 0) {
    return 'No check-in';
  }
  const diffMs = Date.now() - epochMs;
  if (diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function isCheckInStale(epochMs?: number | null): boolean {
  if (!epochMs || epochMs <= 0) return true;
  return Date.now() - epochMs > 24 * 60 * 60 * 1000;
}

export function resolveFirestoreTimeMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null) {
    const record = ts as { toMillis?: () => number; seconds?: number };
    if (typeof record.toMillis === 'function') {
      return record.toMillis();
    }
    if (typeof record.seconds === 'number') {
      return record.seconds * 1000;
    }
  }
  return 0;
}
