/** A battery glyph with the percentage beside it, big enough to read at a glance. `level` is 0..1. */
export function Battery({ level }: { level: number }) {
  const pct = Math.round(level * 100);
  const color = pct > 30 ? 'bg-stamp-green' : pct > 15 ? 'bg-[#e0a43a]' : 'bg-mail-red';
  const text = pct > 15 ? 'text-ink' : 'text-mail-red';
  return (
    <span className={`inline-flex items-center gap-2 font-mono text-base font-bold leading-none tabular-nums ${text}`} title={`battery ${pct}%`}>
      <span className="flex items-center">
        <span className="h-4 w-9 rounded-[3px] border-2 border-current p-[2px]">
          <span className={`block h-full rounded-[1px] ${color}`} style={{ width: `${pct}%` }} />
        </span>
        <span className="h-2 w-1 rounded-r-sm bg-current" />
      </span>
      {pct}%
    </span>
  );
}
