<script setup lang="ts">
import { computed } from 'vue';
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  CheckCircle2,
  Minus,
  Plus,
} from 'lucide-vue-next';
import type {
  SoundChannelId,
  SoundChannelState,
  SoundPresetId,
  TaskItem,
  TimerDurations,
  TimerMode,
} from '../types/cadence';

interface Props {
  mode: TimerMode;
  secondsLeft: number;
  isRunning: boolean;
  durations: TimerDurations;
  activeTask: TaskItem | null;
  pendingTasks: TaskItem[];
  soundChannels: SoundChannelState[];
  isMasterMuted: boolean;
  focusOnly?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  focusOnly: false,
});

const emit = defineEmits<{
  (e: 'mode-change', mode: TimerMode): void;
  (e: 'toggle-run'): void;
  (e: 'reset'): void;
  (e: 'skip'): void;
  (e: 'adjust-duration', mode: TimerMode, deltaMinutes: number): void;
  (e: 'select-active-task', taskId: string | null): void;
  (e: 'toggle-channel', id: SoundChannelId): void;
  (e: 'change-channel-volume', id: SoundChannelId, volume: number): void;
  (e: 'toggle-master-mute'): void;
  (e: 'apply-preset', preset: SoundPresetId): void;
  (e: 'navigate-to-tasks'): void;
}>();

const MODE_LABELS: Record<TimerMode, string> = {
  focus: '深度专注',
  shortBreak: '短时休息',
  longBreak: '长时休整',
};

const MODES: TimerMode[] = ['focus', 'shortBreak', 'longBreak'];

const radius = 112;
const circumference = 2 * Math.PI * radius;

const formattedClock = computed(() => {
  const mins = Math.floor(props.secondsLeft / 60);
  const secs = props.secondsLeft % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
});

const progress = computed(() => {
  const totalSeconds = props.durations[props.mode] * 60;
  return totalSeconds > 0 ? Math.min(1, Math.max(0, 1 - props.secondsLeft / totalSeconds)) : 0;
});

const strokeDashoffset = computed(() => circumference * (1 - progress.value));

const activeChannelCount = computed(
  () => props.soundChannels.filter((c) => c.enabled).length
);

const handleTaskSelectChange = (event: Event) => {
  const target = event.target as HTMLSelectElement;
  emit('select-active-task', target.value || null);
};

const handleVolumeInput = (id: SoundChannelId, event: Event) => {
  const target = event.target as HTMLInputElement;
  emit('change-channel-volume', id, Number(target.value) / 100);
};
</script>

<template>
  <div
    class="grid grid-cols-1 gap-6 items-stretch"
    :class="focusOnly ? '' : 'xl:grid-cols-12'"
  >
    <!-- Primary Focus Instrument -->
    <section
      aria-label="专注计时器"
      class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 flex flex-col justify-between"
      :class="focusOnly ? 'col-span-full' : 'xl:col-span-7'"
    >
      <div
        class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-slate-800"
      >
        <div>
          <h1 class="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {{ MODE_LABELS[mode] }}
          </h1>
          <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">
            <span>{{ durations[mode] }} 分钟节律</span>
            <span aria-hidden="true" class="mx-2">·</span>
            <span>{{ isRunning ? '计时进行中' : '等待启动' }}</span>
          </p>
        </div>

        <!-- Interactive Mode Segmented Tabs -->
        <div
          role="tablist"
          aria-label="计时模式切换"
          class="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto"
        >
          <button
            v-for="m in MODES"
            :key="m"
            role="tab"
            :aria-selected="mode === m"
            type="button"
            class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            :class="
              mode === m
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            "
            @click="emit('mode-change', m)"
          >
            {{ MODE_LABELS[m] }}
          </button>
        </div>
      </div>

      <!-- Center Countdown Dial -->
      <div class="py-8 sm:py-10 flex flex-col items-center justify-center">
        <div class="relative w-64 h-64 flex items-center justify-center">
          <svg
            class="w-full h-full -rotate-90"
            viewBox="0 0 256 256"
            aria-hidden="true"
          >
            <circle
              cx="128"
              cy="128"
              :r="radius"
              fill="none"
              stroke-width="5"
              class="stroke-slate-100 dark:stroke-slate-800"
            />
            <circle
              cx="128"
              cy="128"
              :r="radius"
              fill="none"
              stroke-width="5"
              stroke-linecap="round"
              :stroke-dasharray="circumference"
              :stroke-dashoffset="strokeDashoffset"
              class="transition-[stroke-dashoffset] duration-300 ease-out"
              :class="
                mode === 'focus'
                  ? 'stroke-blue-600 dark:stroke-blue-500'
                  : 'stroke-amber-600 dark:stroke-amber-500'
              "
            />
          </svg>

          <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
            <div
              aria-live="polite"
              class="font-mono tabular-nums text-5xl sm:text-6xl font-semibold tracking-tight text-slate-900 dark:text-slate-50"
            >
              {{ formattedClock }}
            </div>
            <div class="mt-3 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                :disabled="isRunning || durations[mode] <= 5"
                aria-label="减少5分钟"
                class="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                @click="emit('adjust-duration', mode, -5)"
              >
                <Minus class="w-3.5 h-3.5" />
              </button>
              <span class="tabular-nums min-w-14 text-center">
                {{ durations[mode] }} 分钟
              </span>
              <button
                type="button"
                :disabled="isRunning || durations[mode] >= 90"
                aria-label="增加5分钟"
                class="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                @click="emit('adjust-duration', mode, 5)"
              >
                <Plus class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <!-- Primary Controls -->
        <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            class="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            @click="emit('toggle-run')"
          >
            <Pause v-if="isRunning" class="w-4 h-4" />
            <Play v-else class="w-4 h-4" />
            <span>{{ isRunning ? '暂停计时' : '开始计时' }}</span>
          </button>

          <button
            type="button"
            class="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            @click="emit('reset')"
          >
            <RotateCcw class="w-4 h-4" />
            <span>重置</span>
          </button>

          <button
            type="button"
            class="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            @click="emit('skip')"
          >
            <SkipForward class="w-4 h-4" />
            <span>下一阶段</span>
          </button>
        </div>

        <p class="mt-4 text-xs text-slate-400 dark:text-slate-500">
          <span>快捷键：空格 开始或暂停</span>
          <span aria-hidden="true" class="mx-2">·</span>
          <span>R 重置当前计时</span>
        </p>
      </div>

      <!-- Active Task Binding Footer -->
      <div
        class="pt-5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div class="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 min-w-0">
          <CheckCircle2 class="w-4 h-4 text-slate-400 shrink-0" />
          <span class="shrink-0 text-slate-500 dark:text-slate-400">当前关联任务：</span>
          <span
            v-if="activeTask"
            class="font-medium text-slate-900 dark:text-slate-100 truncate"
          >
            {{ activeTask.title }}
          </span>
          <span v-else class="text-slate-400 dark:text-slate-500">
            自由专注（未绑定任务）
          </span>
        </div>

        <div v-if="!focusOnly" class="flex items-center gap-2 shrink-0">
          <select
            aria-label="选择要关联的任务"
            :value="activeTask?.id ?? ''"
            class="text-xs px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 max-w-52 truncate focus-visible:outline-2 focus-visible:outline-blue-600"
            @change="handleTaskSelectChange"
          >
            <option value="">自由专注模式</option>
            <option v-for="t in pendingTasks" :key="t.id" :value="t.id">
              {{ t.title }} ({{ t.completedRounds }}/{{ t.estimatedRounds }})
            </option>
          </select>
          <button
            type="button"
            class="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 px-2 py-1.5 cursor-pointer"
            @click="emit('navigate-to-tasks')"
          >
            管理队列
          </button>
        </div>
      </div>
    </section>

    <!-- Real-time Web Audio Ambient Soundscape Studio -->
    <section
      v-if="!focusOnly"
      aria-label="声学环境混音台"
      class="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 flex flex-col justify-between"
    >
      <div>
        <div
          class="flex items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-slate-800"
        >
          <div>
            <h2
              class="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2"
            >
              <SlidersHorizontal class="w-4 h-4 text-slate-500" />
              <span>环境声学混音台</span>
            </h2>
            <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">
              <span>浏览器实时合成音频</span>
              <span aria-hidden="true" class="mx-2">·</span>
              <span class="tabular-nums">已开启 {{ activeChannelCount }} 路</span>
            </p>
          </div>

          <button
            type="button"
            :aria-label="isMasterMuted ? '取消静音' : '全部静音'"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            :class="
              isMasterMuted
                ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            "
            @click="emit('toggle-master-mute')"
          >
            <VolumeX v-if="isMasterMuted" class="w-3.5 h-3.5" />
            <Volume2 v-else class="w-3.5 h-3.5" />
            <span>{{ isMasterMuted ? '已静音' : '声音开启' }}</span>
          </button>
        </div>

        <!-- Preset Quick Mixes -->
        <div class="mt-5">
          <div class="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">
            快速场景预设
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2">
            <button
              type="button"
              class="px-3 py-2 text-xs font-medium text-left rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap truncate cursor-pointer"
              @click="emit('apply-preset', 'rain-study')"
            >
              雨夜阅读（雨声 + 炉火）
            </button>
            <button
              type="button"
              class="px-3 py-2 text-xs font-medium text-left rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap truncate cursor-pointer"
              @click="emit('apply-preset', 'deep-shield')"
            >
              深度屏蔽（褐噪主声道）
            </button>
            <button
              type="button"
              class="px-3 py-2 text-xs font-medium text-left rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap truncate cursor-pointer"
              @click="emit('apply-preset', 'forest')"
            >
              林间清风（微风 + 细雨）
            </button>
            <button
              type="button"
              class="px-3 py-2 text-xs font-medium text-left rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-500 dark:text-slate-400 transition-colors whitespace-nowrap truncate cursor-pointer"
              @click="emit('apply-preset', 'mute-all')"
            >
              关闭所有声道
            </button>
          </div>
        </div>

        <!-- Individual Channels -->
        <div class="mt-6 divide-y divide-slate-100 dark:divide-slate-800">
          <div
            v-for="ch in soundChannels"
            :key="ch.id"
            class="py-4 first:pt-2 last:pb-0"
          >
            <div class="flex items-center justify-between gap-4">
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {{ ch.label }}
                  </span>
                  <span class="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                    {{ ch.enabled ? `${Math.round(ch.volume * 100)}%` : '未开启' }}
                  </span>
                </div>
                <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {{ ch.description }}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                :aria-checked="ch.enabled"
                :aria-label="`切换${ch.label}`"
                class="relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                :class="ch.enabled ? 'bg-blue-600' : 'bg-slate-200 dark:bg-slate-700'"
                @click="emit('toggle-channel', ch.id)"
              >
                <span
                  class="pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition duration-150"
                  :class="ch.enabled ? 'translate-x-5' : 'translate-x-0'"
                />
              </button>
            </div>

            <div class="mt-3 flex items-center gap-3">
              <input
                type="range"
                min="0"
                max="100"
                :value="Math.round(ch.volume * 100)"
                :aria-label="`${ch.label}音量`"
                class="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-600"
                @input="handleVolumeInput(ch.id, $event)"
              />
            </div>
          </div>
        </div>
      </div>

      <p class="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-400 dark:text-slate-500">
        提示：所有音轨均由本地 Web Audio 引擎实时合成，无需外部音频流量。
      </p>
    </section>
  </div>
</template>
