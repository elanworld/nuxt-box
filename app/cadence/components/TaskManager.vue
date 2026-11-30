<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check, Plus, Search, Trash2, Play } from 'lucide-vue-next';
import type { CreateTaskPayload, TaskItem } from '../types/cadence';

interface Props {
  tasks: TaskItem[];
  activeTaskId: string | null;
  hideAddForm?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  hideAddForm: false,
});

const emit = defineEmits<{
  (e: 'add-task', payload: CreateTaskPayload): void;
  (e: 'toggle-complete', id: string): void;
  (e: 'delete-task', id: string): void;
  (e: 'select-for-focus', id: string): void;
}>();

const CATEGORIES = ['工程开发', '产品规划', '阅读学习', '日常事务'];
const ROUND_OPTIONS = [1, 2, 3, 4, 5, 6, 8];

const title = ref('');
const category = ref(CATEGORIES[0]);
const estimatedRounds = ref(2);
const filter = ref<'all' | 'pending' | 'done'>('all');
const search = ref('');
const titleInputRef = ref<HTMLInputElement | null>(null);

const filteredTasks = computed(() => {
  const q = search.value.trim().toLowerCase();
  return props.tasks.filter((task) => {
    if (filter.value === 'pending' && task.completed) return false;
    if (filter.value === 'done' && !task.completed) return false;
    if (
      q &&
      !task.title.toLowerCase().includes(q) &&
      !task.category.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });
});

const counts = computed(() => {
  const done = props.tasks.filter((t) => t.completed).length;
  return {
    all: props.tasks.length,
    pending: props.tasks.length - done,
    done,
  };
});

const filterTabs = computed(() => [
  { key: 'all' as const, label: `全部 (${counts.value.all})` },
  { key: 'pending' as const, label: `待办 (${counts.value.pending})` },
  { key: 'done' as const, label: `已完成 (${counts.value.done})` },
]);

const handleSubmit = () => {
  const trimmed = title.value.trim();
  if (!trimmed) return;
  emit('add-task', {
    title: trimmed,
    category: category.value,
    estimatedRounds: estimatedRounds.value,
  });
  title.value = '';
  estimatedRounds.value = 2;
};

const resetFilters = () => {
  filter.value = 'all';
  search.value = '';
};

const focusNewTaskInput = () => {
  titleInputRef.value?.focus();
};

defineExpose({
  focusNewTaskInput,
});
</script>

<template>
  <div class="space-y-6">
  <section
      v-if="!hideAddForm"
      aria-label="新增专注任务"
      class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6"
    >
      <h2 class="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
        添加任务到队列
      </h2>
      <form
        class="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        @submit.prevent="handleSubmit"
      >
        <div class="md:col-span-6">
          <label
            for="new-task-title"
            class="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
          >
            任务名称
          </label>
          <input
            id="new-task-title"
            ref="titleInputRef"
            v-model="title"
            type="text"
            placeholder="例如：完成季度复盘幻灯片终稿"
            class="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-blue-600"
          />
        </div>

        <div class="md:col-span-2">
          <label
            for="new-task-category"
            class="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
          >
            分类
          </label>
          <select
            id="new-task-category"
            v-model="category"
            class="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <option v-for="c in CATEGORIES" :key="c" :value="c">
              {{ c }}
            </option>
          </select>
        </div>

        <div class="md:col-span-2">
          <label
            for="new-task-rounds"
            class="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
          >
            预估轮次
          </label>
          <select
            id="new-task-rounds"
            v-model.number="estimatedRounds"
            class="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 tabular-nums focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <option v-for="n in ROUND_OPTIONS" :key="n" :value="n">
              {{ n }} 轮专注
            </option>
          </select>
        </div>

        <div class="md:col-span-2">
          <button
            type="submit"
            :disabled="!title.trim()"
            class="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Plus class="w-4 h-4" />
            <span>添加任务</span>
          </button>
        </div>
      </form>
    </section>

    <!-- Task Table -->
    <section
      aria-label="任务队列列表"
      class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
    >
      <div
        class="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div
          class="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto"
        >
          <button
            v-for="tab in filterTabs"
            :key="tab.key"
            type="button"
            class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer"
            :class="
              filter === tab.key
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            "
            @click="filter = tab.key"
          >
            {{ tab.label }}
          </button>
        </div>

        <div class="relative w-full sm:w-64">
          <Search
            class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            v-model="search"
            type="search"
            placeholder="搜索任务标题或分类"
            aria-label="搜索任务"
            class="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-blue-600"
          />
        </div>
      </div>

      <div v-if="tasks.length === 0" class="py-14 px-6 text-center">
        <p class="text-sm font-medium text-slate-700 dark:text-slate-300">
          当前任务队列为空
        </p>
        <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">
          在上方输入你的下一项工作目标，关联到专注计时器中开始推进。
        </p>
      </div>

      <div v-else-if="filteredTasks.length === 0" class="py-12 px-6 text-center">
        <p class="text-sm font-medium text-slate-700 dark:text-slate-300">
          没有匹配的任务条目
        </p>
        <button
          type="button"
          class="mt-3 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          @click="resetFilters"
        >
          重置筛选条件
        </button>
      </div>

      <div v-else class="divide-y divide-slate-100 dark:divide-slate-800">
        <div
          v-for="task in filteredTasks"
          :key="task.id"
          class="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
          :class="task.id === activeTaskId ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''"
        >
          <div class="flex items-start sm:items-center gap-3 min-w-0">
            <button
              type="button"
              :aria-label="task.completed ? '标记为未完成' : '标记为已完成'"
              class="mt-0.5 sm:mt-0 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              :class="
                task.completed
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'border-slate-300 dark:border-slate-600 hover:border-blue-500'
              "
              @click="emit('toggle-complete', task.id)"
            >
              <Check v-if="task.completed" class="w-3.5 h-3.5" />
            </button>

            <div class="min-w-0">
              <div
                class="text-sm font-medium truncate"
                :class="
                  task.completed
                    ? 'line-through text-slate-400 dark:text-slate-500'
                    : 'text-slate-900 dark:text-slate-100'
                "
              >
                {{ task.title }}
              </div>
              <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                <span>{{ task.category }}</span>
                <span aria-hidden="true">·</span>
                <span class="tabular-nums">
                  已完成 {{ task.completedRounds }} / {{ task.estimatedRounds }} 轮
                </span>
                <template v-if="task.id === activeTaskId">
                  <span aria-hidden="true">·</span>
                  <span class="text-blue-600 dark:text-blue-400 font-medium">
                    当前关联任务
                  </span>
                </template>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2 self-end sm:self-center shrink-0">
            <button
              v-if="!task.completed"
              type="button"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              @click="emit('select-for-focus', task.id)"
            >
              <Play class="w-3 h-3" />
              <span>{{ task.id === activeTaskId ? '回到计时' : '投入专注' }}</span>
            </button>

            <button
              type="button"
              :aria-label="`删除任务 ${task.title}`"
              class="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              @click="emit('delete-task', task.id)"
            >
              <Trash2 class="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
