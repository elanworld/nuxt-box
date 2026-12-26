<script setup lang="ts">
import { nextTick, ref } from 'vue';
import {
  Clock,
  ListTodo,
  BarChart3,
  Sun,
  Moon,
  Plus,
  Menu,
  X,
} from 'lucide-vue-next';
import type { NavSection } from '../types/cadence';
import type { ICadenceRepository } from '../services/cadenceRepository';
import {
  useCadenceWorkspace,
  type FocusRoundCompletePayload,
} from '../composables/useCadenceWorkspace';
import TimerWorkbench from './TimerWorkbench.vue';
import TaskManager from './TaskManager.vue';
import SessionHistory from './SessionHistory.vue';

export interface CadenceWorkspaceProps {
  initialSection?: NavSection;
  storagePrefix?: string;
  repository?: ICadenceRepository;
  manageDocumentTheme?: boolean;
  enableDocumentTitle?: boolean;
  enableKeyboardShortcuts?: boolean;
  shortcutsActive?: boolean;
  showSidebar?: boolean;
  initialActiveTaskId?: string | null;
  timerPersistenceTaskId?: string | null;
  hideQuickNewTask?: boolean;
  hideTaskAddForm?: boolean;
  embedded?: boolean;
  focusOnly?: boolean;
  onFocusRoundComplete?: (payload: FocusRoundCompletePayload) => void | Promise<void>;
  onLibraryFocusStart?: () => void | Promise<void>;
  onLibraryEnterPaused?: (
    payload: import('../composables/useCadenceWorkspace').LibraryEnterPausedPayload
  ) => void | Promise<void>;
  shouldAutoStartOnReady?: () => boolean;
}

const props = withDefaults(defineProps<CadenceWorkspaceProps>(), {
  initialSection: 'timer',
  storagePrefix: 'cadence_',
  repository: undefined,
  manageDocumentTheme: true,
  enableDocumentTitle: true,
  enableKeyboardShortcuts: true,
  shortcutsActive: true,
  showSidebar: true,
  initialActiveTaskId: null,
  timerPersistenceTaskId: null,
  hideQuickNewTask: false,
  hideTaskAddForm: false,
  embedded: false,
  focusOnly: false,
  onFocusRoundComplete: undefined,
  onLibraryFocusStart: undefined,
  onLibraryEnterPaused: undefined,
  shouldAutoStartOnReady: undefined,
});

const SECTION_LABELS: Record<NavSection, string> = {
  timer: '专注计时',
  tasks: '任务队列',
  history: '专注记录',
};

const navItems = [
  { id: 'timer' as const, label: '专注计时', icon: Clock },
  { id: 'tasks' as const, label: '任务队列', icon: ListTodo },
  { id: 'history' as const, label: '专注记录', icon: BarChart3 },
];

const mobileMenuOpen = ref(false);
const taskManagerRef = ref<InstanceType<typeof TaskManager> | null>(null);

const {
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
} = useCadenceWorkspace({
  initialSection: props.focusOnly ? 'timer' : props.initialSection,
  storagePrefix: props.storagePrefix,
  repository: props.repository,
  manageDocumentTheme: props.manageDocumentTheme,
  enableDocumentTitle: props.enableDocumentTitle,
  enableKeyboardShortcuts: props.enableKeyboardShortcuts,
  isShortcutActive: () => props.shortcutsActive,
  initialActiveTaskId: props.initialActiveTaskId,
  timerPersistenceTaskId: props.timerPersistenceTaskId,
  onFocusRoundComplete: props.onFocusRoundComplete,
  onLibraryFocusStart: props.onLibraryFocusStart,
  onLibraryEnterPaused: props.onLibraryEnterPaused,
  shouldAutoStartOnReady: props.shouldAutoStartOnReady,
});

defineExpose({
  isReady: () => isHydrated.value,
  startTimer: () => {
    if (!timer.isRunning.value) {
      timer.start();
    }
  },
  pauseTimer: () => {
    if (timer.isRunning.value) {
      timer.pause({ emitPause: false });
    }
  },
});

const navigateTo = (target: NavSection) => {
  section.value = target;
  mobileMenuOpen.value = false;
};

const handleQuickNewTask = async () => {
  section.value = 'tasks';
  mobileMenuOpen.value = false;
  await nextTick();
  taskManagerRef.value?.focusNewTaskInput();
};
</script>

<template>
  <div
    class="cadence-root flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
    :class="embedded ? 'min-h-[28rem] rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden' : 'min-h-screen'"
  >
    <!-- Desktop Sidebar -->
    <aside
      v-if="showSidebar"
      class="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 justify-between"
    >
      <div class="p-6">
        <div
          class="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
        >
          节律工作台
        </div>

        <nav aria-label="主导航" class="mt-8 space-y-1">
          <button
            v-for="item in navItems"
            :key="item.id"
            type="button"
            class="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            :class="
              section === item.id
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
            "
            @click="navigateTo(item.id)"
          >
            <component :is="item.icon" class="w-4 h-4 shrink-0" />
            <span>{{ item.label }}</span>
          </button>
        </nav>
      </div>

      <!-- Daily Summary in Sidebar Footer -->
      <div class="p-6 border-t border-slate-100 dark:border-slate-800 space-y-3 text-xs">
        <div class="font-medium text-slate-500 dark:text-slate-400">今日节律概览</div>
        <div class="flex items-center justify-between">
          <span class="text-slate-500 dark:text-slate-400">专注时长</span>
          <span class="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
            {{ todaySummary.minutes }} 分钟
          </span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-slate-500 dark:text-slate-400">完成轮次</span>
          <span class="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
            {{ todaySummary.rounds }} 轮
          </span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-slate-500 dark:text-slate-400">待办任务</span>
          <span class="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
            {{ todaySummary.pendingCount }} 项
          </span>
        </div>
      </div>
    </aside>

    <!-- Mobile Drawer -->
    <div v-if="showSidebar && mobileMenuOpen" class="fixed inset-0 z-40 lg:hidden flex">
      <div class="fixed inset-0 bg-slate-900/40" @click="mobileMenuOpen = false" />
      <aside
        class="relative w-64 max-w-[80vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between z-50"
      >
        <div>
          <div class="flex items-center justify-between">
            <span class="text-lg font-semibold tracking-tight">节律工作台</span>
            <button
              type="button"
              aria-label="关闭导航菜单"
              class="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              @click="mobileMenuOpen = false"
            >
              <X class="w-4 h-4" />
            </button>
          </div>
          <nav class="mt-6 space-y-1">
            <button
              v-for="item in navItems"
              :key="item.id"
              type="button"
              class="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              :class="
                section === item.id
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              "
              @click="navigateTo(item.id)"
            >
              <component :is="item.icon" class="w-4 h-4 shrink-0" />
              <span>{{ item.label }}</span>
            </button>
          </nav>
        </div>
      </aside>
    </div>

    <!-- Main Content Area -->
    <div class="flex-1 flex flex-col min-w-0">
      <!-- Top Bar -->
      <header
        v-if="!focusOnly"
        class="h-16 px-4 sm:px-8 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 shrink-0"
      >
        <div class="flex items-center gap-3 min-w-0">
          <button
            v-if="showSidebar"
            type="button"
            aria-label="打开导航菜单"
            class="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            @click="mobileMenuOpen = true"
          >
            <Menu class="w-5 h-5" />
          </button>

          <div
            class="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 whitespace-nowrap truncate"
          >
            <span>工作台</span>
            <span aria-hidden="true">/</span>
            <span class="font-medium text-slate-900 dark:text-slate-100">
              {{ SECTION_LABELS[section] }}
            </span>
          </div>
        </div>

        <div class="flex items-center gap-2.5 shrink-0">
          <!-- Compact inline tabs when embedded without sidebar -->
          <div
            v-if="!showSidebar"
            class="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
          >
            <button
              v-for="item in navItems"
              :key="item.id"
              type="button"
              class="px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              :class="
                section === item.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              "
              @click="navigateTo(item.id)"
            >
              {{ item.label }}
            </button>
          </div>

          <button
            v-if="manageDocumentTheme"
            type="button"
            :aria-label="theme === 'light' ? '切换到深色模式' : '切换到浅色模式'"
            class="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            @click="toggleTheme"
          >
            <Moon v-if="theme === 'light'" class="w-4 h-4" />
            <Sun v-else class="w-4 h-4" />
          </button>

          <button
            v-if="!hideQuickNewTask"
            type="button"
            class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            @click="handleQuickNewTask"
          >
            <Plus class="w-3.5 h-3.5" />
            <span>新建任务</span>
          </button>
        </div>
      </header>

      <!-- Main Viewport -->
      <main class="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
        <div
          v-if="statusNotice"
          role="status"
          class="mb-6 px-4 py-3 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-sm text-blue-800 dark:text-blue-200 flex items-center justify-between gap-4"
        >
          <span>{{ statusNotice }}</span>
          <button
            type="button"
            aria-label="关闭提示"
            class="text-xs font-medium hover:underline shrink-0 cursor-pointer"
            @click="dismissNotice"
          >
            知道了
          </button>
        </div>

        <TimerWorkbench
          v-if="section === 'timer'"
          :focus-only="focusOnly"
          :mode="timer.mode.value"
          :seconds-left="timer.secondsLeft.value"
          :is-running="timer.isRunning.value"
          :durations="timer.durations.value"
          :active-task="activeTask"
          :pending-tasks="pendingTasks"
          :sound-channels="ambientSound.channels.value"
          :is-master-muted="ambientSound.isMasterMuted.value"
          @mode-change="setTimerMode"
          @toggle-run="timer.toggleRun"
          @reset="timer.reset"
          @skip="timer.skip"
          @adjust-duration="timer.adjustDuration"
          @select-active-task="selectTaskForFocus"
          @toggle-channel="ambientSound.toggleChannel"
          @change-channel-volume="ambientSound.setChannelVolume"
          @toggle-master-mute="ambientSound.toggleMasterMute"
          @apply-preset="ambientSound.applyPreset"
          @navigate-to-tasks="navigateTo('tasks')"
        />

        <TaskManager
          v-else-if="!focusOnly && section === 'tasks'"
          ref="taskManagerRef"
          :tasks="tasks"
          :active-task-id="activeTaskId"
          :hide-add-form="hideTaskAddForm"
          @add-task="addTask"
          @toggle-complete="toggleTaskComplete"
          @delete-task="deleteTask"
          @select-for-focus="selectTaskForFocus"
        />

        <SessionHistory
          v-else-if="!focusOnly"
          :sessions="sessions"
          @clear-history="clearSessions"
        />
      </main>
    </div>
  </div>
</template>
