import { describe, expect, it } from 'vitest';
import { addLog } from './store';
import type { LogEntry } from './types';

const entry = (id: number, message: string, time = id * 1000): LogEntry => ({ id, time, level: 'warn', message, kind: 'obstacle' });

describe('addLog', () => {
  it('folds a repeat into one line with a count, moved to the top', () => {
    let logs: LogEntry[] = [];
    logs = addLog(logs, entry(1, 'squeezing through'));
    logs = addLog(logs, entry(2, 'off to room B'));
    logs = addLog(logs, entry(3, 'squeezing through'));
    logs = addLog(logs, entry(4, 'squeezing through'));
    expect(logs.map((l) => [l.message, l.count ?? 1])).toEqual([
      ['squeezing through', 3],
      ['off to room B', 1],
    ]);
    expect(logs[0].time).toBe(4000);
  });

  it('keeps a repeat as a new line once it is old news', () => {
    let logs = addLog([], entry(1, 'squeezing through', 0));
    logs = addLog(logs, entry(2, 'squeezing through', 120_000));
    expect(logs).toHaveLength(2);
  });
});
