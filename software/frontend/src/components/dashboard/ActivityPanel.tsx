import { useState } from 'react';
import { EventLog } from './EventLog';
import { VoicePanel } from './Voice';

type Tab = 'voice' | 'log';

const TAB_LABEL: Record<Tab, string> = { voice: 'voice', log: 'logbook' };

/**
 * Voice commands and the logbook share one spot at the bottom of the sidebar (the camera
 * has its own place at the top). It opens on voice, the hackathon's VoiceOS part.
 */
export function ActivityPanel() {
  const [tab, setTab] = useState<Tab>('voice');
  const tabs = (
    <div className="flex items-baseline gap-3" role="tablist">
      {(['voice', 'log'] as const).map((t) => (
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
  return tab === 'voice' ? <VoicePanel title={tabs} /> : <EventLog title={tabs} />;
}
