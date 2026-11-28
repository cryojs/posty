import { useState } from 'react';
import { Link } from 'react-router-dom';
import { type GlobeLayout, PaperEarthScene } from '../components/globe/PaperEarth';

/** /globe (or /globe?layout=full): a test bench for the paper earth (src/components/globe), not linked from the site. */
export function GlobePreview() {
  const [layout, setLayout] = useState<GlobeLayout>(() =>
    new URLSearchParams(window.location.search).get('layout') === 'full' ? 'full' : 'peek',
  );
  const [speed, setSpeed] = useState(0.05);

  const btn = (on: boolean) =>
    `rounded-full border px-3 py-1 text-sm font-semibold transition-colors ${
      on ? 'border-white bg-white text-[#0e1426]' : 'border-white/40 text-white/80 hover:border-white hover:text-white'
    }`;

  return (
    <div className="relative h-dvh overflow-hidden">
      <PaperEarthScene className="absolute inset-0" layout={layout} speed={speed} />

      <div className="absolute left-4 top-4 flex flex-wrap items-center gap-2 text-white">
        <Link to="/" className="mr-2 text-sm text-white/70 hover:text-white">
          ← home
        </Link>
        <button type="button" className={btn(layout === 'peek')} onClick={() => setLayout('peek')}>
          peek
        </button>
        <button type="button" className={btn(layout === 'full')} onClick={() => setLayout('full')}>
          full
        </button>
        <label className="ml-2 flex items-center gap-2 text-sm text-white/80">
          spin
          <input type="range" min={0} max={0.5} step={0.01} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
        </label>
      </div>
    </div>
  );
}
