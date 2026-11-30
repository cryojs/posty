import type { ReactNode } from 'react';
import { useRobot, type Panel } from '../../robot/store';

const PANELS: { id: Panel; label: string }[] = [
  { id: 'deliver', label: 'deliver a parcel' },
  { id: 'drive', label: 'drive it yourself' },
];

/**
 * Sending Posty somewhere and driving it by hand, as a folder with two tabs: the open tab
 * joins the folder, so it's clear the tabs switch what's inside. Just the contents when
 * the robot can't be driven.
 */
export function PanelFolder({ children }: { children: ReactNode }) {
  const panel = useRobot((s) => s.panel);
  const setPanel = useRobot((s) => s.setPanel);
  const canDrive = useRobot((s) => !!s.client?.teleop);
  if (!canDrive) return <>{children}</>;
  return (
    <section>
      <div className="cr-folder-tabs" role="tablist" aria-label="What to do">
        {PANELS.map((p) => (
          <button
            key={p.id}
            id={`panel-tab-${p.id}`}
            role="tab"
            aria-selected={panel === p.id}
            aria-controls="panel-body"
            onClick={() => setPanel(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div id="panel-body" role="tabpanel" aria-labelledby={`panel-tab-${panel}`} className="cr-folder-body">
        {children}
      </div>
    </section>
  );
}
