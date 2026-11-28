import { useState } from 'react';
import type { FloorPlan } from '../../robot/types';
import { CameraFeed } from './CameraFeed';
import { EventLog } from './EventLog';
import { VoicePanel } from './Voice';
import { useRobot } from '../../robot/store';

type Tab = 'voice' | 'camera' | 'log';

const TAB_LABEL: Record<Tab, string> = { voice: 'voice', camera: 'camera', log: 'logbook' };

/**
 * Voice commands, the robot's camera and the logbook share one spot at the bottom of the
 * sidebar. The public demo opens on voice (the hackathon's VoiceOS part), the live robot on its camera.
 */
export function ActivityPanel({ plan, cameraUrl }: { plan: FloorPlan; cameraUrl?: string }) {
  const demo = useRobot((s) => s.demo);
  const [tab, setTab] = useState<Tab>(demo ? 'voice' : 'camera');
  const tabs = (
    <div className="flex items-baseline gap-3" role="tablist">
      {(['voice', 'camera', 'log'] as const).map((t) => (
        <button
          key={t}
          role="tab"
          aria-selected={tab === t}
          onClick={() => setTab(t)}
          className={`font-hand text-2xl leading-none ${tab === t ? 'text-ink underline decoration-mail-red decoration-2 underline-offset-4' : 'text-ink-faint hover:text-ink-soft'}`}
        >
          {TAB_LABEL[t]}
        </button>
      ))}
    </div>
  );
  if (tab === 'log') return <EventLog title={tabs} />;
  if (tab === 'voice') return <VoicePanel title={tabs} />;
  return (
    <section className="space-y-2">
      {tabs}
      <CameraFeed plan={plan} streamUrl={cameraUrl} />
    </section>
  );
}
