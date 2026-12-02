import type { TimerDurations, TimerMode } from '../types/cadence';

export const TASK_LIBRARY_TIMER_STORAGE_KEY = 'task_library_active_timer_v1';

export interface TimerSnapshot {
  taskId: string;
  mode: TimerMode;
  secondsLeft: number;
  running: boolean;
  deadlineAt: number | null;
}

export type RestoredTimer =
  | { kind: 'none' }
  | { kind: 'running' | 'paused'; snapshot: TimerSnapshot }
  | { kind: 'expired'; snapshot: TimerSnapshot };

const isTimerMode = (value: unknown): value is TimerMode =>
  value === 'focus' || value === 'shortBreak' || value === 'longBreak';

export function createRunningSnapshot(
  taskId: string,
  mode: TimerMode,
  secondsLeft: number,
  now: number,
): TimerSnapshot {
  const remaining = Math.max(0, Math.ceil(secondsLeft));
  return {
    taskId,
    mode,
    secondsLeft: remaining,
    running: true,
    deadlineAt: now + remaining * 1000,
  };
}

export function pauseSnapshot(snapshot: TimerSnapshot, now: number): TimerSnapshot {
  const secondsLeft = snapshot.running && snapshot.deadlineAt !== null
    ? Math.max(0, Math.ceil((snapshot.deadlineAt - now) / 1000))
    : snapshot.secondsLeft;
  return { ...snapshot, secondsLeft, running: false, deadlineAt: null };
}

export function completeSnapshot(
  snapshot: TimerSnapshot,
  durations: TimerDurations,
): TimerSnapshot {
  const mode: TimerMode = snapshot.mode === 'focus' ? 'shortBreak' : 'focus';
  return {
    taskId: snapshot.taskId,
    mode,
    secondsLeft: durations[mode] * 60,
    running: false,
    deadlineAt: null,
  };
}

export function resetSnapshot(
  snapshot: TimerSnapshot,
  durations: TimerDurations,
): TimerSnapshot {
  return {
    taskId: snapshot.taskId,
    mode: snapshot.mode,
    secondsLeft: durations[snapshot.mode] * 60,
    running: false,
    deadlineAt: null,
  };
}

export function restoreSnapshot(
  raw: string | null,
  expectedTaskId: string,
  now: number,
): RestoredTimer {
  if (!raw) return { kind: 'none' };

  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return { kind: 'none' };
    const item = value as Partial<TimerSnapshot>;
    if (
      item.taskId !== expectedTaskId
      || !isTimerMode(item.mode)
      || typeof item.secondsLeft !== 'number'
      || !Number.isFinite(item.secondsLeft)
      || item.secondsLeft < 0
      || typeof item.running !== 'boolean'
      || (item.deadlineAt !== null && item.deadlineAt !== undefined
        && (typeof item.deadlineAt !== 'number' || !Number.isFinite(item.deadlineAt)))
    ) return { kind: 'none' };

    const snapshot: TimerSnapshot = {
      taskId: item.taskId,
      mode: item.mode,
      secondsLeft: Math.ceil(item.secondsLeft),
      running: item.running,
      deadlineAt: item.running && typeof item.deadlineAt === 'number' ? item.deadlineAt : null,
    };

    if (!snapshot.running || snapshot.deadlineAt === null) {
      return { kind: 'paused', snapshot: { ...snapshot, running: false, deadlineAt: null } };
    }

    const secondsLeft = Math.max(0, Math.ceil((snapshot.deadlineAt - now) / 1000));
    const restored = { ...snapshot, secondsLeft };
    return secondsLeft === 0
      ? { kind: 'expired', snapshot: restored }
      : { kind: 'running', snapshot: restored };
  } catch {
    return { kind: 'none' };
  }
}

export function clearTimerSnapshot(storageKey: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKey);
    window.localStorage.removeItem(`${storageKey}:last_completed`);
  } catch {
    // Storage can be unavailable in private browsing; the in-memory timer still works.
  }
}

export function claimTimerCompletion(storageKey: string, taskId: string, deadlineAt: number): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const claimKey = `${storageKey}:last_completed`;
    const previous = JSON.parse(window.localStorage.getItem(claimKey) ?? 'null') as unknown;
    if (
      Array.isArray(previous)
      && previous[0] === taskId
      && previous[1] === deadlineAt
    ) return false;
    const nonce = `${Date.now()}-${Math.random()}`;
    const claim = JSON.stringify([taskId, deadlineAt, nonce]);
    window.localStorage.setItem(claimKey, claim);
    return window.localStorage.getItem(claimKey) === claim;
  } catch {
    // Storage can be unavailable; keep timer completion functional in that case.
    return true;
  }
}
