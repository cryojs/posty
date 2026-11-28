import type { ReactNode } from 'react';
import { PageShell } from '../components/SiteChrome';
import { Arrow } from '../components/doodles';
import { NodeIcon, type IconName } from '../components/how/icons';
import {
  BrainArt,
  BrowserArt,
  HardwareArt,
  StepDelivered,
  StepDrive,
  StepPick,
  StepPlan,
} from '../components/how/illustrations';

/* ------------------------------------------------------------------ *
 * Draft architecture. Most of it doesn't exist yet: update the
 * statuses here as parts get built (see the GitHub issues).
 * ------------------------------------------------------------------ */

type Status = 'built' | 'in progress' | 'planned' | 'tbd';

const STATUS: Record<Status, { dot: string; text: string; label: string }> = {
  built: { dot: 'bg-stamp-green', text: 'text-stamp-green border-stamp-green', label: 'built' },
  'in progress': { dot: 'bg-mail-blue', text: 'text-mail-blue border-mail-blue', label: 'in progress' },
  planned: { dot: 'bg-ink-faint', text: 'text-ink-soft border-ink-soft', label: 'planned' },
  tbd: { dot: 'border-2 border-dashed border-ink-faint bg-transparent', text: 'text-ink-faint border-ink-faint border-dashed', label: 'tbd' },
};

interface Part {
  name: string;
  does: string;
  icon: IconName;
  status: Status;
}

interface Zone {
  title: string;
  where: string;
  status: Status;
  art: ReactNode;
  tint: string;
  parts: Part[];
}

const ZONES: Zone[] = [
  {
    title: 'web app',
    where: 'in your browser',
    status: 'built',
    art: <BrowserArt />,
    tint: 'bg-[#fff6d6]',
    parts: [
      { name: 'Control room', does: '3D map, click-to-send, live stats', icon: 'screen', status: 'built' },
      { name: 'Voice (VoiceOS)', does: 'say it or point and say “go there”, posty drives, the screen shows what it heard', icon: 'mic', status: 'built' },
      { name: 'Robot client', does: 'same code talks to sim or robot', icon: 'plug', status: 'built' },
      { name: 'Simulator', does: 'pretend robot for the demo', icon: 'sim', status: 'built' },
    ],
  },
  {
    title: 'robot brain',
    where: 'ROS 2 + Nav2',
    status: 'planned',
    art: <BrainArt />,
    tint: 'bg-[#e6f1fb]',
    parts: [
      { name: 'rosbridge', does: 'web app ⇄ ROS', icon: 'bridge', status: 'planned' },
      { name: 'Map server', does: 'serves the floor map', icon: 'map', status: 'planned' },
      { name: 'Localization', does: 'where am I?', icon: 'pin', status: 'planned' },
      { name: 'Planner', does: 'route to the goal', icon: 'route', status: 'in progress' },
      { name: 'Controller', does: 'drives + dodges', icon: 'wheel', status: 'planned' },
      { name: 'Behavior tree', does: 'retries when stuck', icon: 'tree', status: 'planned' },
      { name: 'Camera stream', does: 'video to the browser', icon: 'camera', status: 'built' },
    ],
  },
  {
    title: 'hardware',
    where: 'the actual robot',
    status: 'tbd',
    art: <HardwareArt />,
    tint: 'bg-[#fbe6df]',
    parts: [
      { name: 'Computer', does: 'runs ROS 2', icon: 'chip', status: 'tbd' },
      { name: 'Lidar', does: 'sees walls + stuff', icon: 'lidar', status: 'tbd' },
      { name: 'Camera', does: 'eyes', icon: 'camera', status: 'tbd' },
      { name: 'Motors', does: 'wheels + odometry', icon: 'gear', status: 'tbd' },
      { name: 'Battery', does: 'power', icon: 'battery', status: 'tbd' },
      { name: 'LEDs + speaker', does: 'blinks + beeps', icon: 'bulb', status: 'tbd' },
    ],
  },
];

const WIRES: Array<{ label: string; status: Status }> = [
  { label: 'websocket', status: 'planned' },
  { label: 'USB / serial', status: 'tbd' },
];

const MESSAGES: Array<{ what: string; ros: string; from: string; to: string }> = [
  { what: 'the map', ros: '/map', from: 'robot', to: 'web app' },
  { what: 'where it is', ros: '/amcl_pose', from: 'robot', to: 'web app' },
  { what: 'the route', ros: '/plan', from: 'robot', to: 'web app' },
  { what: 'go here / stop', ros: 'navigate_to_pose', from: 'web app', to: 'robot' },
  { what: 'battery', ros: '/battery_state', from: 'robot', to: 'web app' },
  { what: 'camera', ros: 'MJPEG stream', from: 'robot', to: 'web app' },
  { what: 'speed + turning', ros: '/web/velocity', from: 'robot', to: 'web app' },
];

const STEPS: Array<{ title: string; art: ReactNode; bg: string }> = [
  { title: 'pick a spot', art: <StepPick />, bg: 'bg-[#fff2a8]' },
  { title: 'plan a route', art: <StepPlan />, bg: 'bg-[#cfe3ff]' },
  { title: 'drive there', art: <StepDrive />, bg: 'bg-[#ffd6cc]' },
  { title: 'delivered!', art: <StepDelivered />, bg: 'bg-[#d6f0d0]' },
];

/* ---------------- bits ---------------- */

function StatusStamp({ s, className = '' }: { s: Status; className?: string }) {
  return (
    <span
      className={`inline-block -rotate-3 rounded-[3px_5px_4px_6px] border-2 px-1.5 font-mono text-[11px] font-bold uppercase tracking-wider ${STATUS[s].text} ${className}`}
    >
      {STATUS[s].label}
    </span>
  );
}

function Mini({ className = '' }: { className?: string }) {
  // tiny envelope that rides along the wires
  return (
    <svg viewBox="0 0 20 14" className={`h-3.5 w-5 ${className}`} aria-hidden>
      <rect x="1" y="1" width="18" height="12" rx="1.5" fill="var(--color-card)" stroke="var(--color-ink)" strokeWidth="1.5" />
      <path d="M1.5 1.8 L10 8 L18.5 1.8" fill="none" stroke="var(--color-mail-red)" strokeWidth="1.5" />
    </svg>
  );
}

/** Connector between zones: horizontal on wide screens, vertical when stacked. */
function Wire({ label, status }: { label: string; status: Status }) {
  const dashed = status === 'tbd';
  return (
    <div className="flex items-center justify-center lg:w-24 lg:flex-col lg:self-center">
      {/* vertical (stacked layout) */}
      <div className="relative h-16 w-6 lg:hidden">
        <div className={`absolute left-1/2 top-0 h-full -translate-x-1/2 border-l-[3px] ${dashed ? 'border-dashed border-ink/30' : 'border-dashed border-mail-red'}`} />
        {!dashed && (
          <>
            <Mini className="travel-y absolute left-0.5" />
            <Mini className="travel-y absolute left-0.5 [animation-delay:-1.3s] [animation-direction:reverse]" />
          </>
        )}
      </div>
      {/* horizontal (side-by-side layout) */}
      <div className="relative hidden h-6 w-full lg:block">
        <div className={`absolute left-0 top-1/2 w-full -translate-y-1/2 border-t-[3px] ${dashed ? 'border-dashed border-ink/30' : 'border-dashed border-mail-red'}`} />
        {!dashed && (
          <>
            <Mini className="travel-x absolute top-1" />
            <Mini className="travel-x absolute top-1 [animation-delay:-1.3s] [animation-direction:reverse]" />
          </>
        )}
      </div>
      <div className="ml-3 text-center lg:ml-0 lg:mt-2">
        <div className="font-hand text-lg leading-tight text-ink-soft">{label}</div>
        <StatusStamp s={status} className="mt-0.5 scale-90" />
      </div>
    </div>
  );
}

function ZoneCard({ z }: { z: Zone }) {
  const tbd = z.status === 'tbd';
  return (
    <section
      className={`relative flex flex-col overflow-hidden rounded-[18px_12px_20px_14px] border-2 ${tbd ? 'border-dashed border-ink/50' : 'border-ink'} bg-card ${tbd ? '' : 'shadow-[3px_4px_0_var(--color-ink)]'}`}
    >
      <div className={`relative h-32 border-b-2 ${tbd ? 'border-dashed border-ink/40' : 'border-ink'} ${z.tint} px-6 pt-2`}>
        {z.art}
        <StatusStamp s={z.status} className="absolute right-3 top-3 bg-card" />
      </div>
      <div className="px-4 pb-1 pt-3">
        <h3 className="text-2xl font-extrabold leading-none">{z.title}</h3>
        <p className="font-hand text-xl text-ink-soft">{z.where}</p>
      </div>
      <ul className="space-y-1 px-2 pb-3">
        {z.parts.map((p) => (
          <li key={p.name} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-paper-2/70">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 ${p.status === 'tbd' ? 'border-dashed border-ink/40 text-ink-faint' : 'border-ink text-ink'}`}
            >
              <NodeIcon name={p.icon} className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-bold leading-tight">{p.name}</div>
              <div className="truncate text-sm text-ink-soft">{p.does}</div>
            </div>
            <span title={STATUS[p.status].label} className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS[p.status].dot}`} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Envelope({ m, i }: { m: (typeof MESSAGES)[number]; i: number }) {
  const toRobot = m.to === 'robot';
  return (
    <div className="airmail p-1.5 shadow-[2px_3px_0_rgba(31,42,68,.2)]" style={{ rotate: `${[-1.5, 1, -0.5, 1.5, -1, 0.8][i % 6]}deg` }}>
      <div className="paper-bg relative px-4 pb-3 pt-3">
        {/* stamp */}
        <div className="stamp absolute right-2 top-2 w-11">
          <div className={`flex aspect-[4/5] items-center justify-center border border-ink/30 ${toRobot ? 'bg-mail-red/15' : 'bg-mail-blue/15'}`}>
            <span className="font-hand text-2xl leading-none">{toRobot ? '→' : '←'}</span>
          </div>
        </div>
        <div className="font-mono text-[11px] uppercase tracking-widest text-ink-faint">from {m.from}</div>
        <div className="mt-3 pr-12 text-xl font-extrabold leading-tight">{m.what}</div>
        <div className="mt-2 border-b-2 border-dashed border-ink/25 pb-0.5 font-mono text-sm">{m.ros}</div>
        <div className="mt-1 text-right font-hand text-lg text-ink-soft">to: {m.to}</div>
      </div>
    </div>
  );
}

function SectionHead({ n, title }: { n: string; title: string }) {
  return (
    <div className="mb-6 flex items-baseline gap-3">
      <span className="font-hand text-4xl font-bold text-mail-red">{n}</span>
      <h2 className="text-3xl font-extrabold tracking-tight">{title}</h2>
    </div>
  );
}

/* ---------------- page ---------------- */

export function HowItWorks() {
  return (
    <PageShell title="how it works" sub="Draft. Most of the robot side is still being built.">
      {/* 1. the short version */}
      <SectionHead n="01" title="a delivery" />
      <ol className="grid grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-4 lg:gap-x-10">
        {STEPS.map((s, i) => (
          <li key={s.title} className="relative">
            <div
              className={`${s.bg} relative aspect-[16/11] rounded-[14px_10px_16px_12px] border-2 border-ink p-2 shadow-[3px_4px_0_var(--color-ink)]`}
              style={{ rotate: `${[-1.5, 1, -1, 1.5][i]}deg` }}
            >
              {s.art}
              <span className="absolute -left-3 -top-4 flex h-9 w-9 items-center justify-center rounded-full border-2 border-ink bg-card font-hand text-2xl font-bold">
                {i + 1}
              </span>
            </div>
            <p className="mt-3 text-center text-lg font-bold">{s.title}</p>
            {i < STEPS.length - 1 && (
              <Arrow className="absolute -right-11 top-[28%] hidden w-12 text-mail-red lg:block" />
            )}
          </li>
        ))}
      </ol>

      {/* 2. architecture */}
      <div className="mt-24">
        <SectionHead n="02" title="the architecture" />
        <div className="mb-6 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-soft">
          {(Object.keys(STATUS) as Status[]).map((s) => (
            <span key={s} className="flex items-center gap-1.5">
              <span className={`h-2.5 w-2.5 rounded-full ${STATUS[s].dot}`} /> {STATUS[s].label}
            </span>
          ))}
        </div>
        <div className="flex flex-col lg:flex-row lg:items-stretch">
          {ZONES.map((z, i) => (
            <div key={z.title} className="contents">
              <div className="lg:flex lg:flex-1 lg:flex-col [&>section]:lg:flex-1">
                <ZoneCard z={z} />
              </div>
              {i < WIRES.length && <Wire {...WIRES[i]} />}
            </div>
          ))}
        </div>
      </div>

      {/* 3. messages */}
      <div className="mt-24">
        <SectionHead n="03" title="what gets sent" />
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {MESSAGES.map((m, i) => (
            <Envelope key={m.what} m={m} i={i} />
          ))}
        </div>
      </div>
    </PageShell>
  );
}
