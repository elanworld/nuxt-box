import { computed, onMounted, onUnmounted, ref, watch, type Ref } from 'vue';
import type { TimerDurations, TimerMode } from '../types/cadence';
import { DEFAULT_DURATIONS } from '../services/cadenceRepository';
import {
  claimTimerCompletion,
  clearTimerSnapshot,
  completeSnapshot,
  createRunningSnapshot,
  pauseSnapshot,
  resetSnapshot,
  restoreSnapshot,
  type TimerSnapshot,
} from '../utils/timerPersistence';

export interface UseFocusTimerOptions {
  initialDurations?: TimerDurations;
  enableDocumentTitle?: boolean;
  enableKeyboardShortcuts?: boolean;
  isShortcutActive?: () => boolean;
  onPhaseComplete?: (payload: { mode: TimerMode; durationMinutes: number; recorded: boolean }) => void;
  onTimerStart?: (mode: TimerMode) => void;
  onTimerPause?: (mode: TimerMode) => void;
  onDurationsChange?: (durations: TimerDurations) => void;
  persistenceKey?: string;
  persistenceTaskId?: string | null;
  deferPersistenceRestore?: boolean;
}

export function useFocusTimer(options: UseFocusTimerOptions = {}) {
  const durations: Ref<TimerDurations> = ref({
    ...(options.initialDurations ?? DEFAULT_DURATIONS),
  });
  const mode = ref<TimerMode>('focus');
  const secondsLeft = ref<number>(durations.value.focus * 60);
  const isRunning = ref<boolean>(false);

  const totalSeconds = computed(() => durations.value[mode.value] * 60);
  const progress = computed(() => {
    if (totalSeconds.value <= 0) return 0;
    return Math.min(1, Math.max(0, 1 - secondsLeft.value / totalSeconds.value));
  });

  let intervalId: number | null = null;
  let originalTitle: string | null = null;
  let deadlineAt: number | null = null;
  let restoring = false;
  let hasRestoredPersistence = false;

  const saveSnapshot = () => {
    // Embedded task-library timers restore only after task settings load. Do not
    // let that initial settings hydration overwrite the saved running snapshot.
    if (options.deferPersistenceRestore && !hasRestoredPersistence) return;
    if (!options.persistenceKey || !options.persistenceTaskId || typeof window === 'undefined') return;
    try {
      const snapshot: TimerSnapshot = isRunning.value && deadlineAt !== null
        ? {
            taskId: options.persistenceTaskId,
            mode: mode.value,
            secondsLeft: secondsLeft.value,
            running: true,
            deadlineAt,
          }
        : {
            taskId: options.persistenceTaskId,
            mode: mode.value,
            secondsLeft: secondsLeft.value,
            running: false,
            deadlineAt: null,
          };
      window.localStorage.setItem(options.persistenceKey, JSON.stringify(snapshot));
    } catch {
      // Storage can be unavailable in private browsing; the in-memory timer still works.
    }
  };

  const loadSnapshot = (): ReturnType<typeof restoreSnapshot> => {
    if (!options.persistenceKey || !options.persistenceTaskId || typeof window === 'undefined') {
      return { kind: 'none' };
    }
    try {
      const raw = window.localStorage.getItem(options.persistenceKey);
      const restored = restoreSnapshot(
        raw,
        options.persistenceTaskId,
        Date.now(),
      );
      if (raw && restored.kind === 'none') {
        clearTimerSnapshot(options.persistenceKey);
      }
      return restored;
    } catch {
      return { kind: 'none' };
    }
  };

  const restorePersistedState = (): ReturnType<typeof restoreSnapshot>['kind'] => {
    if (hasRestoredPersistence) return isRunning.value ? 'running' : 'none';
    hasRestoredPersistence = true;
    const restored = loadSnapshot();
    if (restored.kind === 'none') return 'none';

    mode.value = restored.snapshot.mode;
    secondsLeft.value = restored.snapshot.secondsLeft;
    if (restored.kind === 'expired') {
      deadlineAt = restored.snapshot.deadlineAt;
      completePhase(true);
    } else if (restored.kind === 'running') {
      restoring = true;
      isRunning.value = true;
      deadlineAt = restored.snapshot.deadlineAt;
      startInterval();
      restoring = false;
      saveSnapshot();
    } else {
      saveSnapshot();
    }
    return restored.kind;
  };

  const stopInterval = () => {
    if (typeof window !== 'undefined' && intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
  };

  const startInterval = () => {
    if (typeof window === 'undefined' || deadlineAt === null) return;
    stopInterval();
    intervalId = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadlineAt! - Date.now()) / 1000));
      secondsLeft.value = remaining;
      if (remaining === 0) {
        completePhase(true);
      }
    }, 250);
  };

  const advancePhase = () => {
    stopInterval();
    deadlineAt = null;
    isRunning.value = false;

    const nextSnapshot = options.persistenceTaskId
      ? completeSnapshot({
          taskId: options.persistenceTaskId,
          mode: mode.value,
          secondsLeft: 0,
          running: false,
          deadlineAt: null,
        }, durations.value)
      : null;
    const nextMode: TimerMode = nextSnapshot?.mode ?? (mode.value === 'focus' ? 'shortBreak' : 'focus');
    mode.value = nextMode;
    secondsLeft.value = nextSnapshot?.secondsLeft ?? durations.value[nextMode] * 60;
    saveSnapshot();
  };

  const completePhase = (recorded: boolean) => {
    const completedMode = mode.value;
    const completedDuration = durations.value[completedMode];
    if (
      recorded
      && options.persistenceKey
      && options.persistenceTaskId
      && deadlineAt !== null
      && !claimTimerCompletion(options.persistenceKey, options.persistenceTaskId, deadlineAt)
    ) {
      advancePhase();
      return;
    }
    options.onPhaseComplete?.({
      mode: completedMode,
      durationMinutes: completedDuration,
      recorded,
    });
    advancePhase();
  };

  const start = () => {
    if (typeof window === 'undefined' || isRunning.value) return;
    options.onTimerStart?.(mode.value);
    const snapshot = options.persistenceTaskId
      ? createRunningSnapshot(options.persistenceTaskId, mode.value, secondsLeft.value, Date.now())
      : null;
    isRunning.value = true;
    deadlineAt = snapshot?.deadlineAt ?? Date.now() + secondsLeft.value * 1000;
    saveSnapshot();
    startInterval();
  };

  const pause = (pauseOptions?: { emitPause?: boolean }): 'completed' | 'paused' | 'idle' => {
    const wasRunning = isRunning.value;
    if (wasRunning && deadlineAt !== null) {
      const paused = options.persistenceTaskId
        ? pauseSnapshot({
            taskId: options.persistenceTaskId,
            mode: mode.value,
            secondsLeft: secondsLeft.value,
            running: true,
            deadlineAt,
          }, Date.now())
        : null;
      secondsLeft.value = paused?.secondsLeft ?? Math.max(0, Math.ceil((deadlineAt - Date.now()) / 1000));
      if (secondsLeft.value === 0) {
        completePhase(true);
        return 'completed';
      }
    }
    isRunning.value = false;
    deadlineAt = null;
    stopInterval();
    saveSnapshot();
    if (wasRunning && (pauseOptions?.emitPause ?? true)) {
      options.onTimerPause?.(mode.value);
    }
    return wasRunning ? 'paused' : 'idle';
  };

  const toggleRun = () => {
    if (isRunning.value) {
      pause();
    } else {
      start();
    }
  };

  const reset = () => {
    const pauseResult = pause({ emitPause: false });
    if (pauseResult === 'completed') return;
    const reset = options.persistenceTaskId
      ? resetSnapshot({
          taskId: options.persistenceTaskId,
          mode: mode.value,
          secondsLeft: secondsLeft.value,
          running: false,
          deadlineAt: null,
        }, durations.value)
      : null;
    secondsLeft.value = reset?.secondsLeft ?? durations.value[mode.value] * 60;
    saveSnapshot();
    if (pauseResult === 'paused') {
      options.onTimerPause?.(mode.value);
    }
  };

  const setMode = (nextMode: TimerMode): 'noop' | 'completed' | 'switched' => {
    if (mode.value === nextMode) return 'noop';
    const pauseResult = pause({ emitPause: false });
    if (pauseResult === 'completed') return 'completed';
    mode.value = nextMode;
    secondsLeft.value = durations.value[nextMode] * 60;
    saveSnapshot();
    return 'switched';
  };

  const skip = () => {
    completePhase(false);
  };

  const adjustDuration = (targetMode: TimerMode, deltaMinutes: number) => {
    if (isRunning.value) return;
    const updated = Math.min(90, Math.max(5, durations.value[targetMode] + deltaMinutes));
    const next: TimerDurations = { ...durations.value, [targetMode]: updated };
    durations.value = next;
    if (targetMode === mode.value) {
      secondsLeft.value = updated * 60;
    }
    saveSnapshot();
    options.onDurationsChange?.(next);
  };

  const setDurations = (next: TimerDurations) => {
    durations.value = { ...next };
    if (!isRunning.value) {
      secondsLeft.value = durations.value[mode.value] * 60;
    }
    saveSnapshot();
  };

  const syncDocumentTitle = () => {
    if (!options.enableDocumentTitle || typeof document === 'undefined') return;
    if (originalTitle === null) {
      originalTitle = document.title;
    }
    if (!isRunning.value) {
      if (originalTitle) {
        document.title = originalTitle;
      }
      return;
    }
    const mins = String(Math.floor(secondsLeft.value / 60)).padStart(2, '0');
    const secs = String(secondsLeft.value % 60).padStart(2, '0');
    const label = mode.value === 'focus' ? '专注' : '休息';
    document.title = `${mins}:${secs} · ${label} | 节律工作台`;
  };

  watch([isRunning, secondsLeft, mode], syncDocumentTitle);

  const handleKeyDown = (e: KeyboardEvent) => {
    if (!options.enableKeyboardShortcuts) return;
    if (options.isShortcutActive && !options.isShortcutActive()) return;

    const target = e.target as HTMLElement | null;
    const tag = target?.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    if (e.code === 'Space') {
      e.preventDefault();
      toggleRun();
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      reset();
    }
  };

  onMounted(() => {
    if (typeof document !== 'undefined' && originalTitle === null) {
      originalTitle = document.title;
    }
    if (typeof window !== 'undefined' && options.enableKeyboardShortcuts) {
      window.addEventListener('keydown', handleKeyDown);
    }

    if (!options.deferPersistenceRestore) restorePersistedState();
  });

  onUnmounted(() => {
    stopInterval();
    if (typeof window !== 'undefined' && options.enableKeyboardShortcuts) {
      window.removeEventListener('keydown', handleKeyDown);
    }
    if (options.enableDocumentTitle && typeof document !== 'undefined' && originalTitle) {
      document.title = originalTitle;
    }
  });

  watch([isRunning, secondsLeft, mode], () => {
    if (!restoring) saveSnapshot();
  }, { flush: 'sync' });

  return {
    durations,
    mode,
    secondsLeft,
    isRunning,
    totalSeconds,
    progress,
    start,
    pause,
    toggleRun,
    reset,
    setMode,
    skip,
    adjustDuration,
    setDurations,
    restorePersistedState,
  };
}
