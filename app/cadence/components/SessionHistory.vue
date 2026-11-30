<script setup lang="ts">
import { computed, ref } from 'vue';
import { Download, Trash2 } from 'lucide-vue-next';
import type { FocusSession, TimerMode } from '../types/cadence';

interface Props {
  sessions: FocusSession[];
}

const props = defineProps<Props>();

const emit = defineEmits<{
  (e: 'clear-history'): void;
}>();

const MODE_LABELS: Record<TimerMode, string> = {
  focus: '深度专注',
  shortBreak: '短时休息',
  longBreak: '长时休整',
};

const FILTER_TABS: { key: 'all' | TimerMode; label: string }[] = [
  { key: 'all', label: '全部记录' },
  { key: 'focus', label: '深度专注' },
  { key: 'shortBreak', label: '短时休息' },
  { key: 'longBreak', label: '长时休整' },
];

const modeFilter = ref<'all' | TimerMode>('all');

const formatDateTime = (iso: string): string => {
  const d = new Date(iso);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hour = String(d.getHours()).padStart(2, '0');
  const minute = String(d.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
};

const stats = computed(() => {
  const focusSessions = props.sessions.filter((s) => s.mode === 'focus');
  const totalMinutes = focusSessions.reduce((acc, s) => acc + s.durationMinutes, 0);

  const todayKey = new Date().toISOString().slice(0, 10);
  const todayMinutes = focusSessions
    .filter((s) => s.completedAt.slice(0, 10) === todayKey)
    .reduce((acc, s) => acc + s.durationMinutes, 0);

  return {
    totalSessions: focusSessions.length,
    totalMinutes,
    todayMinutes,
  };
});

const weeklyBars = computed(() => {
  const days: { dateKey: string; label: string; minutes: number }[] = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const dateKey = d.toISOString().slice(0, 10);
    const label = i === 0 ? '今天' : `${d.getMonth() + 1}/${d.getDate()}`;
    const minutes = props.sessions
      .filter((s) => s.mode === 'focus' && s.completedAt.slice(0, 10) === dateKey)
      .reduce((sum, s) => sum + s.durationMinutes, 0);
    days.push({ dateKey, label, minutes });
  }
  const maxMinutes = Math.max(50, ...days.map((d) => d.minutes));
  return { days, maxMinutes };
});

const filteredSessions = computed(() =>
  props.sessions.filter((s) => (modeFilter.value === 'all' ? true : s.mode === modeFilter.value))
);

const getBarHeight = (minutes: number): string => {
  if (minutes <= 0) return '0%';
  const pct = Math.round((minutes / weeklyBars.value.maxMinutes) * 100);
  return `${Math.max(8, pct)}%`;
};

const handleExportCsv = () => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const header = '完成时间,模式,任务名称,时长(分钟)\n';
  const rows = filteredSessions.value
    .map((s) => {
      const safeTitle = `"${s.taskTitle.replace(/"/g, '""')}"`;
      return `${s.completedAt},${MODE_LABELS[s.mode]},${safeTitle},${s.durationMinutes}`;
    })
    .join('\n');

  const blob = new Blob(['\uFEFF' + header + rows], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `cadence-sessions-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
};
</script>

<template>
  <div class="space-y-6">
    <!-- KPI Overview + 7-Day Distribution -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <section
        aria-label="累计统计"
        class="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between"
      >
        <h2 class="text-base font-semibold text-slate-900 dark:text-slate-100">
          专注产出概览
        </h2>

        <div class="mt-6 grid grid-cols-3 gap-4 divide-x divide-slate-100 dark:divide-slate-800">
          <div class="pr-2">
            <div class="text-xs text-slate-500 dark:text-slate-400">今日专注</div>
            <div class="mt-1 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
              {{ stats.todayMinutes }}
              <span class="text-xs font-normal text-slate-500 ml-1">分</span>
            </div>
          </div>
          <div class="px-3">
            <div class="text-xs text-slate-500 dark:text-slate-400">累计专注</div>
            <div class="mt-1 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
              {{ stats.totalMinutes }}
              <span class="text-xs font-normal text-slate-500 ml-1">分</span>
            </div>
          </div>
          <div class="pl-3">
            <div class="text-xs text-slate-500 dark:text-slate-400">完成轮次</div>
            <div class="mt-1 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
              {{ stats.totalSessions }}
              <span class="text-xs font-normal text-slate-500 ml-1">轮</span>
            </div>
          </div>
        </div>

        <p class="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          每次自然结束的专注计时会自动归档到下方台账。
        </p>
      </section>

      <section
        aria-label="近七日专注分布"
        class="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6"
      >
        <div class="flex items-center justify-between gap-4 mb-6">
          <h2 class="text-base font-semibold text-slate-900 dark:text-slate-100">
            近 7 日专注时长分布
          </h2>
          <span class="text-xs text-slate-500 dark:text-slate-400">单位：分钟</span>
        </div>

        <div class="grid grid-cols-7 gap-3 items-end h-36 pt-4">
          <div
            v-for="day in weeklyBars.days"
            :key="day.dateKey"
            class="flex flex-col items-center h-full justify-end"
          >
            <span class="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1.5">
              {{ day.minutes > 0 ? day.minutes : '0' }}
            </span>
            <div class="w-full max-w-9 h-24 bg-slate-100 dark:bg-slate-800 rounded-md flex items-end overflow-hidden">
              <div
                :style="{ height: getBarHeight(day.minutes) }"
                class="w-full bg-blue-600 dark:bg-blue-500 rounded-t-sm transition-all duration-300"
              />
            </div>
            <span class="text-xs text-slate-500 dark:text-slate-400 mt-2 whitespace-nowrap">
              {{ day.label }}
            </span>
          </div>
        </div>
      </section>
    </div>

    <!-- Session Ledger Table -->
    <section
      aria-label="专注记录明细"
      class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
    >
      <div
        class="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div
          class="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto"
        >
          <button
            v-for="tab in FILTER_TABS"
            :key="tab.key"
            type="button"
            class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            :class="
              modeFilter === tab.key
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            "
            @click="modeFilter = tab.key"
          >
            {{ tab.label }}
          </button>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <button
            type="button"
            :disabled="filteredSessions.length === 0"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            @click="handleExportCsv"
          >
            <Download class="w-3.5 h-3.5" />
            <span>导出 CSV</span>
          </button>
          <button
            type="button"
            :disabled="sessions.length === 0"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            @click="emit('clear-history')"
          >
            <Trash2 class="w-3.5 h-3.5" />
            <span>清空记录</span>
          </button>
        </div>
      </div>

      <div v-if="filteredSessions.length === 0" class="py-14 px-6 text-center">
        <p class="text-sm font-medium text-slate-700 dark:text-slate-300">
          暂无专注记录
        </p>
        <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">
          完成一轮专注计时或点击“下一阶段”后，记录会显示在这里。
        </p>
      </div>

      <div v-else class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr
              class="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40"
            >
              <th class="py-3 px-5">完成时间</th>
              <th class="py-3 px-5">关联任务</th>
              <th class="py-3 px-5">阶段类型</th>
              <th class="py-3 px-5 text-right">时长</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            <tr
              v-for="session in filteredSessions"
              :key="session.id"
              class="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
            >
              <td
                class="py-3 px-5 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap"
              >
                {{ formatDateTime(session.completedAt) }}
              </td>
              <td
                class="py-3 px-5 font-medium text-slate-900 dark:text-slate-100 max-w-md truncate"
              >
                {{ session.taskTitle }}
              </td>
              <td class="py-3 px-5 text-xs whitespace-nowrap">
                <span
                  :class="
                    session.mode === 'focus'
                      ? 'text-blue-600 dark:text-blue-400 font-medium'
                      : 'text-amber-600 dark:text-amber-400'
                  "
                >
                  {{ MODE_LABELS[session.mode] }}
                </span>
              </td>
              <td
                class="py-3 px-5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap"
              >
                {{ session.durationMinutes }} 分钟
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
