/**
 * A battery cut from paper, with the percentage beside it, big enough to read at a glance.
 * The charge sits in a groove like the control room's switches. `level` is 0..1.
 */
export function Battery({ level }: { level: number }) {
  const pct = Math.round(level * 100);
  const fill = pct > 30 ? 'bg-stamp-green' : pct > 15 ? 'bg-[#e0a43a]' : 'bg-mail-red';
  const text = pct > 15 ? 'text-ink' : 'text-mail-red';
  return (
    <span className={`inline-flex items-center gap-2 font-paper text-[15px] font-semibold leading-none tabular-nums ${text}`} title={`battery ${pct}%`}>
      <span className="flex items-center" aria-hidden>
        <span className="h-[16px] w-[30px] rounded-[6px_7px_6px_7px] bg-[#e3ecf0] p-[3px] shadow-[inset_0_1px_2px_rgba(31,42,68,.2)]">
          <span
            className={`block h-full min-w-[4px] rounded-[3px] shadow-[inset_0_-2px_0_rgba(0,0,0,.14)] ${fill}`}
            style={{ width: `${pct}%` }}
          />
        </span>
        <span className="ml-px h-[7px] w-[3px] rounded-r-[2px] bg-[#cfdce3]" />
      </span>
      {pct}%
    </span>
  );
}
