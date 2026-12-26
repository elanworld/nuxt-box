<script setup lang="ts">
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Copy,
  Play,
  Plus,
  RefreshCw,
  Search,
  Timer,
  X,
} from 'lucide-vue-next'
import {
  statusLabel,
  statusTextClass,
  formatTaskTime,
  taskStatusOptions,
  taskPriorityOptions,
  priorityLabel,
  priorityTextClass,
} from '../composables/useTaskLabels'
import { useTaskWriter } from '../composables/useTaskWriter'
import { useTomatoEnabled } from '../composables/useTomatoEnabled'
import { useTaskStartFlow } from '../composables/useTaskStartFlow'

type TaskRow = {
  id: string
  title: string
  description: string | null
  tags: string[]
  status: string
  priority: string
  createdAt: string
  updatedAt: string
}

const tabs = [
  { key: 'active', label: '待办' },
  { key: 'done', label: '已办' },
  { key: 'all', label: '全部' },
] as const

const activeTab = ref<(typeof tabs)[number]['key']>('active')
const searchQuery = ref('')
const priorityFilter = ref<'all' | 'high' | 'medium' | 'low'>('all')
const tagFilter = ref('')

const tasks = ref<TaskRow[]>([])
const loading = ref(false)
const error = ref('')
const copyFeedback = ref<{ taskId: string; message: string }>()
let copyTimer: ReturnType<typeof setTimeout> | null = null

const showCreate = ref(false)
const createTitle = ref('')
const createDescription = ref('')
const createTags = ref<string[]>([])
const createTagDraft = ref('')
const createStatus = ref<(typeof taskStatusOptions)[number]['value']>('todo')
const createPriority = ref<(typeof taskPriorityOptions)[number]['value']>('medium')
const createMessage = ref('任务已创建')

const { enabled: tomatoEnabled } = useTomatoEnabled()
const { createTask, saving, actionError } = useTaskWriter()
const requestFetch = useRequestFetch()

const {
  cadenceSyncVersion,
  cadenceMutationVersion,
  actionError: startError,
  saving: startSaving,
  openStartModal,
  openFocus,
  restoreCadenceTarget,
} = useTaskStartFlow(loadTasks)

let loadSeq = 0
const loadedTab = ref<(typeof tabs)[number]['key'] | null>(null)

const filteredTasks = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const p = priorityFilter.value
  const tag = tagFilter.value.trim().toLowerCase()
  return tasks.value.filter((task) => {
    if (p !== 'all' && (task.priority || 'medium') !== p) return false
    if (tag && !task.tags.some((t) => t.toLowerCase() === tag)) return false
    if (!q) return true
    return (
      task.title.toLowerCase().includes(q)
      || (task.description ?? '').toLowerCase().includes(q)
      || task.tags.some((t) => t.toLowerCase().includes(q))
    )
  })
})

const hasActiveClientFilters = computed(
  () => Boolean(searchQuery.value.trim() || priorityFilter.value !== 'all' || tagFilter.value),
)

const summaryStats = computed(() => {
  const total = tasks.value.length
  const doing = tasks.value.filter((t) => t.status === 'doing').length
  const high = tasks.value.filter((t) => t.priority === 'high' && t.status !== 'done' && t.status !== 'cancelled').length
  return { total, doing, high }
})

function resetClientFilters() {
  searchQuery.value = ''
  priorityFilter.value = 'all'
  tagFilter.value = ''
}

function toggleTagFilter(tag: string) {
  tagFilter.value = tagFilter.value === tag ? '' : tag
}

async function loadTasks() {
  const requestedTab = activeTab.value
  const reqId = ++loadSeq
  const mutationAtStart = cadenceMutationVersion.value
  loading.value = true
  error.value = ''
  try {
    const { tasks: rows } = await requestFetch<{ tasks: TaskRow[] }>('/api/tasks', {
      query: { status: requestedTab },
    })
    if (reqId !== loadSeq) return
    tasks.value = rows.map((row) => ({
      ...row,
      priority: row.priority ?? 'medium',
      createdAt: formatTaskTime(row.createdAt),
      updatedAt: formatTaskTime(row.updatedAt),
    }))
    loadedTab.value = requestedTab
    if (tomatoEnabled.value && mutationAtStart === cadenceMutationVersion.value) {
      restoreCadenceTarget(tasks.value, {
        authoritativeActiveList: requestedTab === 'active' || requestedTab === 'all',
      })
    }
  } catch (e) {
    if (reqId === loadSeq) {
      error.value = e instanceof Error ? e.message : '加载失败'
    }
  } finally {
    if (reqId === loadSeq) {
      loading.value = false
    }
  }
}

async function submitCreate() {
  actionError.value = ''
  const title = createTitle.value.trim()
  if (!title) {
    actionError.value = '请填写标题'
    return
  }
  saving.value = true
  try {
    const newTaskTab = (
      { todo: 'active', doing: 'active', paused: 'active', done: 'done', cancelled: 'all' } as const
    )[createStatus.value]
    await createTask({
      title,
      description: createDescription.value.trim() || null,
      tags: [...createTags.value, createTagDraft.value.trim()].filter(Boolean),
      status: createStatus.value,
      priority: createPriority.value,
      message: createMessage.value.trim() || '任务已创建',
    })
    createTitle.value = ''
    createDescription.value = ''
    createTags.value = []
    createTagDraft.value = ''
    createStatus.value = 'todo'
    createPriority.value = 'medium'
    createMessage.value = '任务已创建'
    showCreate.value = false
    if (activeTab.value === newTaskTab || activeTab.value === 'all') {
      await loadTasks()
    } else {
      activeTab.value = newTaskTab
    }
  } catch (e) {
    actionError.value = e instanceof Error ? e.message : '创建失败'
  } finally {
    saving.value = false
  }
}

async function copyTask(task: TaskRow) {
  const content = task.description ? `${task.title}\n${task.description}` : task.title
  if (copyTimer) clearTimeout(copyTimer)
  try {
    await navigator.clipboard.writeText(content)
    copyFeedback.value = { taskId: task.id, message: '已复制' }
  } catch {
    copyFeedback.value = { taskId: task.id, message: '复制失败' }
  }
  copyTimer = setTimeout(() => {
    if (copyFeedback.value?.taskId === task.id) {
      copyFeedback.value = undefined
    }
  }, 2000)
}

watch(activeTab, () => loadTasks(), { immediate: true })
watch(cadenceSyncVersion, () => {
  void loadTasks()
})
watch(tomatoEnabled, (enabled) => {
  if (enabled && loadedTab.value !== null) {
    restoreCadenceTarget(tasks.value, {
      authoritativeActiveList: loadedTab.value === 'active' || loadedTab.value === 'all',
    })
  }
})

onUnmounted(() => {
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <div class="space-y-6">
    <!-- Workspace Header: clear focal anchor & single primary CTA -->
    <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
      <div class="space-y-1.5">
        <h1 class="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
          任务列表
        </h1>
        <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span>共 <span class="font-mono tabular-nums">{{ summaryStats.total }}</span> 项</span>
          <template v-if="summaryStats.doing > 0">
            <span aria-hidden="true" class="text-slate-300 dark:text-slate-600">·</span>
            <span class="text-blue-700 dark:text-blue-400">
              <span class="font-mono tabular-nums">{{ summaryStats.doing }}</span> 项进行中
            </span>
          </template>
          <template v-if="summaryStats.high > 0">
            <span aria-hidden="true" class="text-slate-300 dark:text-slate-600">·</span>
            <span class="text-rose-700 dark:text-rose-400">
              <span class="font-mono tabular-nums">{{ summaryStats.high }}</span> 项高优先
            </span>
          </template>
        </p>
      </div>

      <button
        type="button"
        class="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40"
        :class="
          showCreate
            ? 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
        "
        @click="showCreate = !showCreate"
      >
        <X v-if="showCreate" class="w-4 h-4 shrink-0" aria-hidden="true" />
        <Plus v-else class="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{{ showCreate ? '收起表单' : '新建任务' }}</span>
      </button>
    </div>

    <!-- Create Task Panel -->
    <form
      v-if="showCreate"
      class="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5"
      @submit.prevent="submitCreate"
    >
      <div class="flex items-center justify-between gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
        <h2 class="text-base font-semibold text-slate-900 dark:text-slate-100">新建任务</h2>
        <button
          type="button"
          class="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer"
          @click="showCreate = false"
        >
          取消
        </button>
      </div>

      <div class="space-y-4">
        <label class="block space-y-1.5">
          <span class="block text-xs font-medium text-slate-600 dark:text-slate-400">标题</span>
          <input
            v-model="createTitle"
            type="text"
            required
            maxlength="500"
            placeholder="简明描述这项任务的目标"
            class="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors"
          />
        </label>

        <label class="block space-y-1.5">
          <span class="block text-xs font-medium text-slate-600 dark:text-slate-400">说明（选填）</span>
          <textarea
            v-model="createDescription"
            rows="3"
            placeholder="补充背景、验收条件或关联线索"
            class="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors resize-y"
          />
        </label>

        <TaskTagInput v-model="createTags" v-model:draft="createTagDraft" />

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label class="block space-y-1.5">
            <span class="block text-xs font-medium text-slate-600 dark:text-slate-400">初始状态</span>
            <div class="relative">
              <select
                v-model="createStatus"
                class="w-full h-10 appearance-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-8 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors cursor-pointer"
              >
                <option v-for="opt in taskStatusOptions" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
              <ChevronDown
                class="w-4 h-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
            </div>
          </label>

          <label class="block space-y-1.5">
            <span class="block text-xs font-medium text-slate-600 dark:text-slate-400">重要等级</span>
            <div class="relative">
              <select
                v-model="createPriority"
                class="w-full h-10 appearance-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-8 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors cursor-pointer"
              >
                <option v-for="opt in taskPriorityOptions" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
              <ChevronDown
                class="w-4 h-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
            </div>
          </label>

          <label class="block space-y-1.5">
            <span class="block text-xs font-medium text-slate-600 dark:text-slate-400">首条进展说明</span>
            <input
              v-model="createMessage"
              type="text"
              placeholder="默认：任务已创建"
              class="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors"
            />
          </label>
        </div>
      </div>

      <p v-if="actionError" class="text-sm text-rose-600 dark:text-rose-400" role="alert">
        {{ actionError }}
      </p>

      <div class="flex items-center justify-end gap-3 pt-2">
        <button
          type="button"
          class="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          @click="showCreate = false"
        >
          取消
        </button>
        <button
          type="submit"
          :disabled="saving"
          class="h-10 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-55 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
        >
          {{ saving ? '提交中…' : '创建任务' }}
        </button>
      </div>
    </form>

    <!-- Filter & Search Bar -->
    <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
      <nav
        aria-label="任务筛选"
        class="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 self-start"
      >
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          class="px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40"
          :class="
            activeTab === tab.key
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          "
          @click="activeTab = tab.key"
        >
          {{ tab.label }}
        </button>
      </nav>

      <div class="flex flex-1 md:flex-initial items-center gap-2.5 min-w-0">
        <div class="relative flex-1 md:w-64 min-w-0">
          <Search
            class="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            v-model="searchQuery"
            type="search"
            aria-label="搜索任务"
            placeholder="搜索标题、说明或标签…"
            class="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-8 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors"
          />
          <button
            v-if="searchQuery"
            type="button"
            aria-label="清空搜索"
            class="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            @click="searchQuery = ''"
          >
            <X class="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div class="relative shrink-0">
          <select
            v-model="priorityFilter"
            aria-label="按重要等级筛选"
            class="h-9 appearance-none rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-3 pr-8 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors cursor-pointer"
          >
            <option value="all">全部等级</option>
            <option value="high">高优先</option>
            <option value="medium">中优先</option>
            <option value="low">低优先</option>
          </select>
          <ChevronDown
            class="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
        </div>
      </div>
    </div>

    <!-- Active Tag Filter Strip -->
    <div
      v-if="tagFilter"
      class="flex items-center justify-between gap-3 px-4 py-2 rounded-lg bg-slate-100/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300"
    >
      <span>
        已筛选标签：<strong class="font-medium text-slate-900 dark:text-slate-100">#{{ tagFilter }}</strong>
        <span aria-hidden="true" class="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
        <span><span class="font-mono tabular-nums">{{ filteredTasks.length }}</span> 项匹配</span>
      </span>
      <button
        type="button"
        class="text-blue-600 dark:text-blue-400 hover:underline font-medium whitespace-nowrap cursor-pointer"
        @click="tagFilter = ''"
      >
        清除标签筛选
      </button>
    </div>

    <p v-if="startError" class="text-sm text-rose-600 dark:text-rose-400" role="alert">
      {{ startError }}
    </p>

    <!-- Main Task Sheet: single-elevation container with subtle hairline dividers -->
    <section
      aria-label="任务清单"
      class="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
    >
      <!-- Loading Skeleton -->
      <div v-if="loading" class="divide-y divide-slate-100 dark:divide-slate-800/80" aria-busy="true">
        <div v-for="n in 4" :key="n" class="px-5 py-4 sm:px-6 space-y-2.5 animate-pulse">
          <div class="flex items-center justify-between gap-4">
            <div class="h-4 w-56 rounded bg-slate-200 dark:bg-slate-800" />
            <div class="h-3.5 w-24 rounded bg-slate-100 dark:bg-slate-800/80" />
          </div>
          <div class="h-3.5 w-3/4 rounded bg-slate-100 dark:bg-slate-800/70" />
          <div class="h-3 w-36 rounded bg-slate-100 dark:bg-slate-800/60" />
        </div>
      </div>

      <!-- Error State -->
      <div v-else-if="error" class="px-6 py-12 text-center space-y-3">
        <p class="text-sm font-medium text-rose-600 dark:text-rose-400">{{ error }}</p>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          @click="loadTasks()"
        >
          <RefreshCw class="w-3.5 h-3.5" aria-hidden="true" />
          <span>重新加载</span>
        </button>
      </div>

      <!-- Empty State -->
      <div v-else-if="filteredTasks.length === 0" class="px-6 py-14 text-center space-y-3">
        <ClipboardList class="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" aria-hidden="true" />
        <div class="space-y-1">
          <p class="text-sm font-medium text-slate-700 dark:text-slate-200">
            {{ hasActiveClientFilters ? '没有符合筛选条件的任务' : '当前列表暂无任务' }}
          </p>
          <p class="text-xs text-slate-500 dark:text-slate-400">
            {{ hasActiveClientFilters ? '调整搜索关键词或优先级条件后重新查看。' : '新建第一条任务，开始记录进展与专注节律。' }}
          </p>
        </div>
        <div class="pt-1">
          <button
            v-if="hasActiveClientFilters"
            type="button"
            class="inline-flex items-center h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            @click="resetClientFilters"
          >
            重置筛选
          </button>
          <button
            v-else
            type="button"
            class="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer"
            @click="showCreate = true"
          >
            <Plus class="w-3.5 h-3.5" aria-hidden="true" />
            <span>新建任务</span>
          </button>
        </div>
      </div>

      <!-- Task List Rows -->
      <ul v-else class="divide-y divide-slate-100 dark:divide-slate-800/80 list-none m-0 p-0">
        <li
          v-for="task in filteredTasks"
          :key="task.id"
          class="group px-5 py-4 sm:px-6 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors duration-150"
        >
          <article class="space-y-2">
            <!-- Row 1: Title + Clean Unboxed Priority & Status Text -->
            <div class="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1.5 sm:gap-4">
              <h2 class="m-0 min-w-0 text-[15px] font-semibold leading-snug tracking-tight">
                <NuxtLink
                  :to="`/tasks/${task.id}`"
                  class="text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 rounded"
                >
                  {{ task.title }}
                </NuxtLink>
              </h2>

              <div class="flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0">
                <span :class="priorityTextClass(task.priority)">{{ priorityLabel(task.priority) }}优先</span>
                <span aria-hidden="true" class="text-slate-300 dark:text-slate-600">·</span>
                <span class="font-medium" :class="statusTextClass(task.status)">
                  {{ statusLabel(task.status) }}
                </span>
              </div>
            </div>

            <!-- Row 2: Description -->
            <p
              v-if="task.description"
              class="m-0 text-sm text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2 whitespace-pre-wrap break-words max-w-3xl"
            >
              {{ task.description }}
            </p>

            <!-- Row 3: Quiet Unboxed Metadata (Timestamp · Tags) + Single-Line Actions -->
            <div class="pt-1 flex flex-wrap items-center justify-between gap-3">
              <div class="flex flex-wrap items-center gap-x-3 sm:gap-x-2 gap-y-1 text-xs text-slate-400 dark:text-slate-500 min-w-0">
                <span class="whitespace-nowrap">
                  更新于 <time class="font-mono tabular-nums">{{ task.updatedAt }}</time>
                </span>
                <template v-if="task.tags.length">
                  <span aria-hidden="true" class="hidden sm:inline text-slate-300 dark:text-slate-700">·</span>
                  <div class="inline-flex flex-wrap items-center gap-x-2 gap-y-1" aria-label="任务标签">
                    <button
                      v-for="tag in task.tags"
                      :key="tag"
                      type="button"
                      class="text-xs transition-colors cursor-pointer"
                      :class="
                        tagFilter === tag
                          ? 'text-blue-600 dark:text-blue-400 font-medium underline underline-offset-2'
                          : 'text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400'
                      "
                      @click="toggleTagFilter(tag)"
                    >
                      #{{ tag }}
                    </button>
                  </div>
                </template>
              </div>

              <div class="flex items-center gap-2 shrink-0">
                <button
                  v-if="tomatoEnabled && task.status === 'todo'"
                  type="button"
                  :aria-label="`开始任务「${task.title}」`"
                  :disabled="startSaving"
                  class="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-blue-200 dark:border-blue-900/70 bg-blue-50/70 dark:bg-blue-950/40 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-900/50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  @click="openStartModal(task)"
                >
                  <Play class="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>开始</span>
                </button>
                <button
                  v-else-if="tomatoEnabled && (task.status === 'doing' || task.status === 'paused')"
                  type="button"
                  :aria-label="`专注任务「${task.title}」`"
                  :disabled="startSaving"
                  class="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-blue-200 dark:border-blue-900/70 bg-blue-50/70 dark:bg-blue-950/40 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-900/50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  @click="openFocus(task)"
                >
                  <Timer class="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>专注</span>
                </button>

                <button
                  type="button"
                  :aria-label="`复制任务「${task.title}」`"
                  class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  @click="copyTask(task)"
                >
                  <Check
                    v-if="copyFeedback?.taskId === task.id && copyFeedback.message === '已复制'"
                    class="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0"
                    aria-hidden="true"
                  />
                  <Copy v-else class="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span role="status">
                    {{ copyFeedback?.taskId === task.id ? copyFeedback.message : '复制' }}
                  </span>
                </button>

                <NuxtLink
                  :to="`/tasks/${task.id}`"
                  :aria-label="`查看任务「${task.title}」详情`"
                  class="inline-flex items-center gap-0.5 h-8 px-2 rounded-md text-xs font-medium text-slate-400 dark:text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>详情</span>
                  <ChevronRight class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </NuxtLink>
              </div>
            </div>
          </article>
        </li>
      </ul>
    </section>
  </div>
</template>
