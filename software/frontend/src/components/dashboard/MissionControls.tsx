import { BRAND } from '../../brand';
import { useShallow } from 'zustand/react/shallow';
import { previewDistance, useRobot } from '../../robot/store';
import type { Building } from '../../robot/types';
import { DockIcon, HaltIcon } from '../icons';
import { fmtDuration, fmtMeters } from './format';
import { RoomPicker } from './RoomPicker';

const SIM_SPEED = 0.6;

export function MissionControls({ building }: { building: Building }) {
  const {
    motors,
    status,
    trip,
    robotFloor,
    pendingGoal,
    previewPath,
    clickMode,
    client,
    clearPending,
    sendPending,
    cancel,
    confirmElevator,
    returnHome,
    setClickMode,
    simSpeed,
  } = useRobot(
    // only what this panel shows: not the pose, speed and scans that change every tick
    useShallow((s) => ({
      motors: s.snapshot?.motors,
      status: s.snapshot?.status,
      trip: s.snapshot?.trip ?? null,
      robotFloor: s.snapshot?.floor,
      pendingGoal: s.pendingGoal,
      previewPath: s.previewPath,
      clickMode: s.clickMode,
      client: s.client,
      clearPending: s.clearPending,
      sendPending: s.sendPending,
      cancel: s.cancel,
      confirmElevator: s.confirmElevator,
      returnHome: s.returnHome,
      setClickMode: s.setClickMode,
      simSpeed: s.simSpeed,
    })),
  );
  const motorsOff = !!motors && !motors.armed;
  const active = status === 'navigating' || status === 'blocked' || status === 'awaiting_elevator';
  const riding = status === 'riding';
  const destinations = building.floors.flatMap((f) => f.destinations);
  const crossFloor = pendingGoal?.floor !== undefined && pendingGoal.floor !== robotFloor;
  const dist = previewDistance(previewPath);
  const name = BRAND.name.toLowerCase();

  return (
    <section className="space-y-3">
      {trip && (status === 'awaiting_elevator' || riding) && (
        // the robot can't press elevator buttons, so a human has to call it
        <div className="cr-card rotate-[0.6deg] !bg-marker p-3">
          <span className="cr-label">
            {trip.elevatorName} · floor {trip.fromFloor} → {trip.toFloor}
          </span>
          {riding ? (
            <p className="font-hand text-2xl leading-tight text-ink">riding to floor {trip.toFloor}…</p>
          ) : (
            <>
              <p className="font-hand text-2xl leading-tight text-ink">
                can someone call the elevator for {name}? (going to floor {trip.toFloor})
              </p>
              <button onClick={confirmElevator} className="sticker sticker-red relative mt-3 flex w-full items-center justify-center py-2 text-base">
                elevator is here ✓
              </button>
            </>
          )}
        </div>
      )}

      {/* the shipping label: where it's going, how far, and the send button */}
      {/* z-20: the room list opens over the buttons below */}
      <div className="cr-card cr-airmail relative z-20 rotate-[-0.4deg]">
        <div className="px-3 pb-4 pt-4">
          <div className="flex items-baseline justify-between">
            <h3 className="cr-title">deliver to</h3>
            {pendingGoal && (
              <button onClick={clearPending} className="font-hand text-lg leading-none text-ink-soft hover:text-mail-red">
                nvm
              </button>
            )}
          </div>
          <RoomPicker destinations={destinations} disabled={riding} />
          <div className="mt-1 min-h-5">
            {!pendingGoal ? (
              <p className="font-hand text-lg leading-tight text-ink-faint">or click anywhere on the map</p>
            ) : previewPath && crossFloor ? (
              <p className="font-mono text-xs text-ink-soft">
                floor {pendingGoal.floor}, via the elevator · {fmtMeters(dist)} to the elevator first
              </p>
            ) : previewPath ? (
              <p className="font-mono text-xs text-ink-soft">
                {fmtMeters(dist)} by route · about {fmtDuration((dist ?? 0) / SIM_SPEED / (client?.isSimulated ? simSpeed : 1))}
              </p>
            ) : (
              <p className="font-hand text-lg leading-tight text-mail-red">hmm, {name} can’t get there.</p>
            )}
          </div>
          <button
            disabled={!pendingGoal || !previewPath || motorsOff}
            onClick={sendPending}
            className="sticker sticker-red relative mt-3 flex w-full items-center justify-center py-2 text-lg"
          >
            {active && pendingGoal ? 'change of plans, go here' : `send ${name}!`}
          </button>
          {motorsOff && pendingGoal && (
            <p className="mt-1 font-hand text-lg leading-tight text-mail-red">turn the motors on first.</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button onClick={cancel} disabled={!active} className="sticker sticker-sm relative flex items-center justify-center gap-2 py-1.5 text-sm">
          <HaltIcon />
          stop
        </button>
        <button onClick={returnHome} disabled={riding} className="sticker sticker-sm relative flex items-center justify-center gap-2 py-1.5 text-sm">
          <DockIcon />
          go home
        </button>
      </div>

      {client?.setPose && (
        <button
          onClick={() => setClickMode(clickMode === 'pose' ? 'navigate' : 'pose')}
          className={`w-full text-left font-hand text-lg leading-tight ${clickMode === 'pose' ? 'text-mail-blue' : 'text-ink-soft hover:text-ink'}`}
        >
          {clickMode === 'pose' ? '× never mind, keep the old position' : `${name} lost? set where it is on the map`}
        </button>
      )}
    </section>
  );
}
