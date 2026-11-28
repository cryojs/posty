import { useState } from 'react';
import type { FloorPlan } from '../../robot/types';
import { CameraFeed } from './CameraFeed';
import { EventLog } from './EventLog';

type Tab = 'log' | 'camera';

/** The robot's camera and the logbook share one spot at the bottom of the sidebar; the camera shows first. */
export function ActivityPanel({ plan, cameraUrl }: { plan: FloorPlan; cameraUrl?: string }) {
  const [tab, setTab] = useState<Tab>('camera');
  const tabs = (
    <div className="flex items-baseline gap-3" role="tablist">
      {(['camera', 'log'] as const).map((t) => (
        <button
          key={t}
          role="tab"
          aria-selected={tab === t}
          onClick={() => setTab(t)}
          className={`font-hand text-2xl leading-none ${tab === t ? 'text-ink underline decoration-mail-red decoration-2 underline-offset-4' : 'text-ink-faint hover:text-ink-soft'}`}
        >
          {t === 'log' ? 'logbook' : 'camera'}
        </button>
      ))}
    </div>
  );
  if (tab === 'log') return <EventLog title={tabs} />;
  return (
    <section className="space-y-2">
      {tabs}
      <CameraFeed plan={plan} streamUrl={cameraUrl} />
    </section>
  );
}
