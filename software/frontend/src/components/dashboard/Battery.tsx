/** A little battery glyph with the percentage beside it. `level` is 0..1. */
export function Battery({ level }: { level: number }) {
  const pct = Math.round(level * 100);
  const color = pct > 30 ? 'bg-stamp-green' : pct > 15 ? 'bg-[#e0a43a]' : 'bg-mail-red';
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums" title={`battery ${pct}%`}>
      <span className="flex items-center">
        <span className="h-2.5 w-6 rounded-[2px] border-[1.5px] border-current p-px">
          <span className={`block h-full rounded-[1px] ${color}`} style={{ width: `${pct}%` }} />
        </span>
        <span className="h-1.5 w-0.5 rounded-r-sm bg-current" />
      </span>
      {pct}%
    </span>
  );
}
