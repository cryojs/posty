import { PageShell } from '../components/SiteChrome';
import { BUILD_PHOTOS } from '../data/build';

const TILTS = [-2, 1.5, -1, 2, -1.5, 1];

export function Build() {
  return (
    <PageShell title="the build" sub="Photos from the workbench.">
      <div className="grid grid-cols-2 gap-6 sm:gap-8 md:grid-cols-3">
        {BUILD_PHOTOS.map((p, i) => (
          <figure
            key={p.caption}
            className="relative bg-card p-2.5 pb-0 shadow-[1px_3px_8px_rgba(31,42,68,.18)]"
            style={{ rotate: `${TILTS[i % TILTS.length]}deg` }}
          >
            {i % 2 === 0 && <span className="tape -top-3 left-1/2 -translate-x-1/2 rotate-2" />}
            {p.src ? (
              <img
                src={`${import.meta.env.BASE_URL}${p.src}`}
                alt={p.caption}
                loading="lazy"
                className="aspect-square w-full object-cover"
              />
            ) : (
              <div className="flex aspect-square w-full flex-col items-center justify-center gap-2 border-2 border-dashed border-ink/25 bg-paper-2 text-ink-faint">
                <svg viewBox="0 0 32 32" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
                  <path d="M4 10 Q4 8 6 8 H10 L12 5 H20 L22 8 H26 Q28 8 28 10 V25 Q28 27 26 27 H6 Q4 27 4 25 Z" />
                  <circle cx="16" cy="17" r="5" />
                </svg>
                <span className="font-hand text-lg">photo coming soon</span>
              </div>
            )}
            <figcaption className="py-2 text-center font-hand text-xl">{p.caption}</figcaption>
          </figure>
        ))}
      </div>
    </PageShell>
  );
}
