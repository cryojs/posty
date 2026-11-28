export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}

export function fmtMeters(m: number | null | undefined): string {
  if (m == null || !Number.isFinite(m)) return '—';
  return m >= 100 ? `${m.toFixed(0)} m` : `${m.toFixed(1)} m`;
}
