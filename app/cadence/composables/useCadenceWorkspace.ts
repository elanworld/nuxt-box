import { computed, onMounted, onUnmounted, ref } from 'vue';
import type {
  CreateTaskPayload,
  DailySummary,
  FocusSession,
  NavSection,
  TaskItem,
  ThemeMode,
  TimerDurations,
  TimerMode,
} from '../types/cadence';
import {
  createCadenceRepository,
  type ICadenceRepository,
} from '../services/cadenceRepository';
import { useAmbientSound } from './useAmbientSound';
import { useFocusTimer } from './useFocusTimer';
import {
  shouldAutoStartAfterRestore,
  TASK_LIBRARY_TIMER_STORAGE_KEY,
} from '../utils/timerPersistence';
import {
  flashDocumentTitle,
  notifyPhaseComplete,
  prepareNotificationsOnFirstStart,
} from '../utils/phaseAlerts';

export interface FocusRoundCompletePayload {
  mode: TimerMode;
  durationMinutes: number;
  completedRounds: number;
  tomatoTaskId: string | null;
}

export type LibraryEnterPausedPayload = {
  recordedRound: boolean;
  completedRounds?: number;
  durationMinutes?: number;
};

export interface UseCadenceWorkspaceOptions {
  initialSection?: NavSection;
  storagePrefix?: string;
  repository?: ICadenceRepository;
  manageDocumentTheme?: boolean;
  enableDocumentTitle?: boolean;
  enableKeyboardShortcuts?: boolean;
  isShortcutActive?: () => boolean;
  initialActiveTaskId?: string | null;
  timerPersistenceTaskId?: string | null;
  onFocusRoundComplete?: (payload: FocusRoundCompletePayload) => void | Promise<void>;
  onLibraryFocusStart?: () => void | Promise<void>;
  onLibraryEnterPaused?: (payload: LibraryEnterPausedPayload) => void | Promise<void>;
  shouldAutoStartOnReady?: () => boolean;
}

export function useCadenceWorkspace(options: UseCadenceWorkspaceOptions = {}) {
  const repository = options.repository ?? createCadenceRepository(options.storagePrefix);
  const manageDocumentTheme = options.manageDocumentTheme ?? true;

  const section = ref<NavSection>(options.initialSection ?? 'timer');
  const theme = ref<ThemeMode>('light');
  const tasks = ref<TaskItem[]>([]);
  const sessions = ref<FocusSession[]>([]);
  const activeTaskId = ref<string | null>(null);
  const statusNotice = ref<string | null>(null);
  const isHydrated = ref<boolean>(false);

  let noticeTimeoutId: number | null = null;

  const ambientSound = useAmbientSound();

  const clearNoticeTimer = () => {
    if (typeof window !== 'undefined' && noticeTimeoutId !== null) {
      window.clearTimeout(noticeTimeoutId);
      noticeTimeoutId = null;
    }
  };

  const showNotice = (message: string) => {
    statusNotice.value = message;
    clearNoticeTimer();
    if (typeof window !== 'undefined') {
      noticeTimeoutId = window.setTimeout(() => {
        statusNotice.value = null;
      }, 5000);
    }
  };

  const dismissNotice = () => {
    clearNoticeTimer();
    statusNotice.value = null;
  };

  const activeTask = computed<TaskItem | null>(
    () => tasks.value.find((t) => t.id === activeTaskId.value) ?? null
  );

  const pendingTasks = computed<TaskItem[]>(() =>
    tasks.value.filter((t) => !t.completed)
  );

  const todaySummary = computed<DailySummary>(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const todayFocus = sessions.value.filter(
      (s) => s.mode === 'focus' && s.completedAt.slice(0, 10) === todayKey
    );
    const minutes = todayFocus.reduce((acc, s) => acc + s.durationMinutes, 0);
    return {
      minutes,
      rounds: todayFocus.length,
      pendingCount: pendingTasks.value.length,
    };
  });

  const syncLibraryPause = async (
    completedFocus: boolean,
    recordedRound: boolean,
    completedRounds?: number,
    durationMinutes?: number
  ) => {
    if (!completedFocus || !options.onLibraryEnterPaused) return;
    await options.onLibraryEnterPaused({
      recordedRound,
      completedRounds,
      durationMinutes,
    });
  };

  const timer = useFocusTimer({
    enableDocumentTitle: options.enableDocumentTitle ?? true,
    enableKeyboardShortcuts: options.enableKeyboardShortcuts ?? true,
    isShortcutActive: () =>
      (options.isShortcutActive ? options.isShortcutActive() : true) && section.value === 'timer',
    persistenceKey: options.timerPersistenceTaskId ? TASK_LIBRARY_TIMER_STORAGE_KEY : undefined,
    persistenceTaskId: options.timerPersistenceTaskId,
    deferPersistenceRestore: true,
    onDurationsChange: (nextDurations: TimerDurations) => {
      void repository.saveDurations(nextDurations);
    },
    onTimerStart: (startedMode) => {
      if (startedMode === 'focus') {
        ambientSound.wakeAudioForTimer();
        void prepareNotificationsOnFirstStart();
        void options.onLibraryFocusStart?.();
      }
    },
    onTimerPause: (pausedMode) => {
      if (pausedMode === 'focus') {
        void syncLibraryPause(true, false);
      }
    },
    onPhaseComplete: async ({ mode, durationMinutes, recorded }) => {
      ambientSound.playCompletionChime();
      notifyPhaseComplete(mode);
      const alertTitle = mode === 'focus' ? '专注结束，该休息了' : '休息结束，可以继续专注';
      flashDocumentTitle(alertTitle);

      if (recorded) {
        const currentTask = activeTask.value;
        const created = await repository.createSession({
          taskId: currentTask?.id ?? null,
          taskTitle: currentTask ? currentTask.title : '自由专注时段',
          mode,
          durationMinutes,
          completedAt: new Date().toISOString(),
        });
        sessions.value = [created, ...sessions.value];

        if (mode === 'focus' && currentTask) {
          const nextRounds = currentTask.completedRounds + 1;
          tasks.value = tasks.value.map((t) =>
            t.id === currentTask.id ? { ...t, completedRounds: nextRounds } : t
          );
          await repository.updateTask(currentTask.id, { completedRounds: nextRounds });
          await syncLibraryPause(true, true, nextRounds, durationMinutes);
        } else if (mode === 'focus') {
          await syncLibraryPause(true, false, undefined, durationMinutes);
        }
      } else if (mode === 'focus') {
        await syncLibraryPause(true, false, undefined, durationMinutes);
      }

      showNotice(
        mode === 'focus'
          ? '本轮专注已完成，已切换至短时休息'
          : '休息结束，已准备好开始下一轮专注'
      );
    },
  });

  const setTimerMode = (nextMode: TimerMode) => {
    const wasFocus = timer.mode.value === 'focus';
    if (timer.setMode(nextMode) === 'switched' && wasFocus && nextMode !== 'focus') {
      void syncLibraryPause(true, false);
    }
  };

  const applyThemeToDom = (mode: ThemeMode) => {
    if (!manageDocumentTheme || typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', mode === 'dark');
  };

  const toggleTheme = async () => {
    const next: ThemeMode = theme.value === 'light' ? 'dark' : 'light';
    theme.value = next;
    applyThemeToDom(next);
    await repository.saveTheme(next);
  };

  const addTask = async (payload: CreateTaskPayload) => {
    const created = await repository.createTask(payload);
    tasks.value = [created, ...tasks.value];
    if (!activeTaskId.value) {
      activeTaskId.value = created.id;
    }
    return created;
  };

  const toggleTaskComplete = async (id: string) => {
    const target = tasks.value.find((t) => t.id === id);
    if (!target) return;
    const nextCompleted = !target.completed;
    tasks.value = tasks.value.map((t) =>
      t.id === id ? { ...t, completed: nextCompleted } : t
    );
    if (activeTaskId.value === id && nextCompleted) {
      activeTaskId.value = null;
    }
    await repository.updateTask(id, { completed: nextCompleted });
  };

  const deleteTask = async (id: string) => {
    tasks.value = tasks.value.filter((t) => t.id !== id);
    if (activeTaskId.value === id) {
      activeTaskId.value = null;
    }
    await repository.deleteTask(id);
  };

  const selectTaskForFocus = (id: string | null) => {
    activeTaskId.value = id;
    if (id) {
      section.value = 'timer';
    }
  };

  const clearSessions = async () => {
    sessions.value = [];
    await repository.clearSessions();
  };

  onMounted(async () => {
    const [loadedTasks, loadedSessions, loadedDurations, loadedTheme] = await Promise.all([
      repository.getTasks(),
      repository.getSessions(),
      repository.getDurations(),
      repository.getTheme(),
    ]);

    tasks.value = loadedTasks;
    sessions.value = loadedSessions;
    timer.setDurations(loadedDurations);
    theme.value = loadedTheme;
    applyThemeToDom(loadedTheme);

    if (options.initialActiveTaskId) {
      activeTaskId.value = options.initialActiveTaskId;
    } else {
      const firstPending = loadedTasks.find((t) => !t.completed);
      activeTaskId.value = firstPending ? firstPending.id : null;
    }
    isHydrated.value = true;
    const restoredKind = timer.restorePersistedState();
    const shouldAutoStart = Boolean(options.shouldAutoStartOnReady?.());
    if (shouldAutoStartAfterRestore(shouldAutoStart, restoredKind, timer.isRunning.value)) {
      timer.start();
    }
  });

  onUnmounted(() => {
    clearNoticeTimer();
  });

  return {
    section,
    theme,
    tasks,
    sessions,
    activeTaskId,
    activeTask,
    pendingTasks,
    todaySummary,
    statusNotice,
    isHydrated,
    timer,
    ambientSound,
    toggleTheme,
    addTask,
    toggleTaskComplete,
    deleteTask,
    selectTaskForFocus,
    clearSessions,
    dismissNotice,
    setTimerMode,
  };
}
