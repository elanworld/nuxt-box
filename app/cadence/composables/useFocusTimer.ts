import { computed, onMounted, onUnmounted, ref, watch, type Ref } from 'vue';
import type { TimerDurations, TimerMode } from '../types/cadence';
import { DEFAULT_DURATIONS } from '../services/cadenceRepository';

export interface UseFocusTimerOptions {
  initialDurations?: TimerDurations;
  enableDocumentTitle?: boolean;
  enableKeyboardShortcuts?: boolean;
  isShortcutActive?: () => boolean;
  onPhaseComplete?: (payload: { mode: TimerMode; durationMinutes: number; recorded: boolean }) => void;
  onTimerStart?: (mode: TimerMode) => void;
  onDurationsChange?: (durations: TimerDurations) => void;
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

  const stopInterval = () => {
    if (typeof window !== 'undefined' && intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
  };

  const completePhase = (recorded: boolean) => {
    stopInterval();
    isRunning.value = false;

    const completedMode = mode.value;
    const completedDuration = durations.value[completedMode];
    options.onPhaseComplete?.({
      mode: completedMode,
      durationMinutes: completedDuration,
      recorded,
    });

    const nextMode: TimerMode = completedMode === 'focus' ? 'shortBreak' : 'focus';
    mode.value = nextMode;
    secondsLeft.value = durations.value[nextMode] * 60;
  };

  const start = () => {
    if (typeof window === 'undefined' || isRunning.value) return;
    options.onTimerStart?.(mode.value);
    isRunning.value = true;
    stopInterval();
    intervalId = window.setInterval(() => {
      if (secondsLeft.value <= 1) {
        secondsLeft.value = 0;
        completePhase(true);
        return;
      }
      secondsLeft.value -= 1;
    }, 1000);
  };

  const pause = () => {
    isRunning.value = false;
    stopInterval();
  };

  const toggleRun = () => {
    if (isRunning.value) {
      pause();
    } else {
      start();
    }
  };

  const reset = () => {
    pause();
    secondsLeft.value = durations.value[mode.value] * 60;
  };

  const setMode = (nextMode: TimerMode) => {
    pause();
    mode.value = nextMode;
    secondsLeft.value = durations.value[nextMode] * 60;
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
    options.onDurationsChange?.(next);
  };

  const setDurations = (next: TimerDurations) => {
    durations.value = { ...next };
    if (!isRunning.value) {
      secondsLeft.value = durations.value[mode.value] * 60;
    }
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
  };
}
