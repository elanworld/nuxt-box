<script setup lang="ts">
import {
  ArrowLeft,
  ChevronDown,
  Pencil,
  Play,
  RefreshCw,
  Timer,
  Trash2,
} from 'lucide-vue-next'
import {
  statusLabel,
  statusTextClass,
  formatTaskTime,
  taskStatusOptions,
  taskPriorityOptions,
  priorityLabel,
  priorityTextClass,
} from '../../composables/useTaskLabels'
import { useTaskWriter } from '../../composables/useTaskWriter'
import { useTomatoEnabled } from '../../composables/useTomatoEnabled'
import { useTaskStartFlow } from '../../composables/useTaskStartFlow'
import { waitForPendingCadenceSync } from '../../composables/useCadenceFocusState'
import { syncShadowTaskCompleted } from '../../composables/useLibraryCadenceLinks'

const route = useRoute()
const taskId = computed(() => String(route.params.id))

type TaskDetail = {
  task: {
    id: string
    title: string
    description: string | null
    tags: string[]
    status: string
    priority: string
    createdAt: string
    updatedAt: string
  }
  updates: Array<{
    id: string
    status: string | null
    message: string
    createdAt: string
  }>
}

const { data, error, pending, refresh } = await useAsyncData(
  () => `task-${taskId.value}`,
  () => useRequestFetch()<TaskDetail>(`/api/tasks/${taskId.value}`),
  { watch: [taskId] },
)

const editing = ref(false)
const confirmingDelete = ref(false)
const editTitle = ref('')
const editDescription = ref('')
const editTags = ref<string[]>([])
const editTagDraft = ref('')
const editStatus = ref('todo')
const editPriority = ref('medium')
const editMessage = ref('')

const { enabled: tomatoEnabled } = useTomatoEnabled()
const { updateTask, removeTask, saving, actionError } = useTaskWriter()

const {
  cadenceSyncVersion,
  actionError: startError,
  saving: startSaving,
  openStartModal,
  openFocus,
  clearCadenceTarget,
  syncCadenceTaskChange,
  restoreCadenceTarget,
} = useTaskStartFlow(refresh)

const busy = computed(() => saving.value || startSaving.value)

watch(
  data,
  (value) => {
    if (!value?.task || editing.value) return
    editTitle.value = value.task.title
    editDescription.value = value.task.description ?? ''
    editTags.value = [...value.task.tags]
    editTagDraft.value = ''
    editStatus.value = value.task.status
    editPriority.value = value.task.priority ?? 'medium'
    editMessage.value = ''
  },
  { immediate: true },
)

watch([data, tomatoEnabled], ([value, enabled]) => {
  if (!enabled || !value?.task) return
  restoreCadenceTarget([value.task])
}, { immediate: true })

watch(cadenceSyncVersion, () => {
  void refresh()
})

function startEdit() {
  editing.value = true
  confirmingDelete.value = false
  actionError.value = ''
  if (data.value?.task) {
    editTitle.value = data.value.task.title
    editDescription.value = data.value.task.description ?? ''
    editTags.value = [...data.value.task.tags]
    editTagDraft.value = ''
    editStatus.value = data.value.task.status
    editPriority.value = data.value.task.priority ?? 'medium'
    editMessage.value = ''
  }
}

async function submitEdit() {
  if (busy.value) return
  actionError.value = ''
  const title = editTitle.value.trim()
  const message = editMessage.value.trim()
  if (!title) {
    actionError.value = '请填写标题'
    return
  }
  if (!message) {
    actionError.value = '请填写本次进展说明'
    return
  }
  saving.value = true
  try {
    await updateTask(taskId.value, {
      title,
      description: editDescription.value.trim() || null,
      status: editStatus.value,
      priority: editPriority.value,
      tags: [...editTags.value, editTagDraft.value.trim()].filter(Boolean),
      message,
    })
    await syncShadowTaskCompleted(taskId.value, editStatus.value === 'done')
    syncCadenceTaskChange(
      { id: taskId.value, title, status: editStatus.value },
      { pauseTimerIfPaused: true },
    )
    editing.value = false
    await refresh()
  } catch (e) {
    actionError.value = e instanceof Error ? e.message : '保存失败'
  } finally {
    saving.value = false
  }
}

async function changeStatus(event: Event) {
  const select = event.target as HTMLSelectElement
  const task = data.value?.task
  const status = select.value
  if (!task || busy.value || status === task.status) return

  actionError.value = ''
  saving.value = true
  try {
    await updateTask(task.id, {
      status,
      message: `状态更新为：${statusLabel(status)}`,
    })
    await syncShadowTaskCompleted(task.id, status === 'done')
    syncCadenceTaskChange(
      { id: task.id, title: task.title, status },
      { pauseTimerIfPaused: true },
    )
    await refresh()
  } catch (e) {
    select.value = task.status
    actionError.value = e instanceof Error ? e.message : '状态保存失败'
  } finally {
    saving.value = false
  }
}

async function executeDelete() {
  if (!import.meta.client || busy.value) return
  actionError.value = ''
  saving.value = true
  try {
    await waitForPendingCadenceSync(taskId.value)
    await removeTask(taskId.value)
    clearCadenceTarget(taskId.value)
    await navigateTo('/')
  } catch (e) {
    actionError.value = e instanceof Error ? e.message : '删除失败'
    confirmingDelete.value = false
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <!-- Top Back Breadcrumb -->
    <div>
      <NuxtLink
        to="/"
        class="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
      >
        <ArrowLeft class="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>返回任务列表</span>
      </NuxtLink>
    </div>

    <!-- Loading Skeleton -->
    <div
      v-if="pending"
      class="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 animate-pulse"
      aria-busy="true"
    >
      <div class="h-3.5 w-28 rounded bg-slate-200 dark:bg-slate-800" />
      <div class="h-7 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
      <div class="h-4 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
      <div class="h-4 w-5/6 rounded bg-slate-100 dark:bg-slate-800/70" />
    </div>

    <!-- Error State -->
    <div
      v-else-if="error"
      class="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3"
    >
      <p class="text-sm font-medium text-rose-600 dark:text-rose-400">加载任务详情失败</p>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        @click="refresh()"
      >
        <RefreshCw class="w-3.5 h-3.5" aria-hidden="true" />
        <span>重试</span>
      </button>
    </div>

    <!-- Populated 2-Column Editorial Detail View -->
    <div v-else-if="data" class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <!-- Left Main Column -->
      <div class="lg:col-span-8 space-y-6">
        <article class="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-7">
          <!-- Clean Unboxed Metadata Kicker -->
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span :class="priorityTextClass(data.task.priority)">
              {{ priorityLabel(data.task.priority) }}优先
            </span>
            <span aria-hidden="true" class="text-slate-300 dark:text-slate-600">·</span>
            <span class="font-medium" :class="statusTextClass(data.task.status)">
              {{ statusLabel(data.task.status) }}
            </span>
            <template v-if="data.task.tags.length">
              <span aria-hidden="true" class="text-slate-300 dark:text-slate-600">·</span>
              <span class="text-slate-500 dark:text-slate-400">
                {{ data.task.tags.map((t) => `#${t}`).join(' · ') }}
              </span>
            </template>
          </div>

          <!-- Title -->
          <h1 class="mt-2.5 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 leading-snug text-balance">
            {{ data.task.title }}
          </h1>

          <!-- Description Prose -->
          <p
            v-if="data.task.description"
            class="mt-4 text-[15px] leading-7 text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words"
          >
            {{ data.task.description }}
          </p>
          <p v-else class="mt-4 text-sm text-slate-400 dark:text-slate-500">
            暂无详细说明
          </p>

          <!-- Tabular Timestamps -->
          <p class="mt-5 text-xs text-slate-400 dark:text-slate-500">
            创建于 <time class="font-mono tabular-nums">{{ formatTaskTime(data.task.createdAt) }}</time>
            <span aria-hidden="true" class="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
            更新于 <time class="font-mono tabular-nums">{{ formatTaskTime(data.task.updatedAt) }}</time>
          </p>

          <!-- Action Bar -->
          <div class="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2.5">
              <button
                v-if="tomatoEnabled && !editing && data.task.status === 'todo'"
                type="button"
                :disabled="busy"
                class="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                @click="openStartModal(data.task)"
              >
                <Play class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>开始专注</span>
              </button>
              <button
                v-else-if="tomatoEnabled && !editing && (data.task.status === 'doing' || data.task.status === 'paused')"
                type="button"
                :disabled="busy"
                class="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                @click="openFocus(data.task)"
              >
                <Timer class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>继续专注</span>
              </button>

              <button
                v-if="!editing"
                type="button"
                :disabled="busy"
                class="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                @click="startEdit"
              >
                <Pencil class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>编辑</span>
              </button>

              <label v-if="!editing" class="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span class="whitespace-nowrap">状态</span>
                <span class="relative inline-flex items-center">
                  <select
                    aria-label="快捷切换状态"
                    :value="data.task.status"
                    :disabled="busy"
                    class="h-9 appearance-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-8 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors cursor-pointer"
                    @change="changeStatus"
                  >
                    <option v-for="opt in taskStatusOptions" :key="opt.value" :value="opt.value">
                      {{ opt.label }}
                    </option>
                  </select>
                  <ChevronDown
                    class="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                </span>
              </label>

              <button
                type="button"
                :disabled="busy"
                class="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                @click="refresh()"
              >
                <RefreshCw class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>刷新</span>
              </button>
            </div>

            <button
              v-if="!confirmingDelete"
              type="button"
              :disabled="busy"
              class="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              @click="confirmingDelete = true"
            >
              <Trash2 class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>删除</span>
            </button>
          </div>

          <!-- Inline Delete Confirmation (iframe-safe, no window.confirm) -->
          <div
            v-if="confirmingDelete"
            role="alertdialog"
            aria-label="确认删除任务"
            class="mt-4 p-4 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <p class="text-xs text-rose-800 dark:text-rose-200">
              确定删除该任务？删除后无法恢复（含全部进展历史）。
            </p>
            <div class="flex items-center gap-2 shrink-0">
              <button
                type="button"
                :disabled="busy"
                class="h-8 px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                @click="confirmingDelete = false"
              >
                取消
              </button>
              <button
                type="button"
                :disabled="busy"
                class="h-8 px-3 rounded-md bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
                @click="executeDelete"
              >
                {{ saving ? '删除中…' : '确认删除' }}
              </button>
            </div>
          </div>

          <p v-if="actionError" class="mt-4 text-sm text-rose-600 dark:text-rose-400" role="alert">
            {{ actionError }}
          </p>
          <p v-if="startError" class="mt-3 text-sm text-rose-600 dark:text-rose-400" role="alert">
            {{ startError }}
          </p>
        </article>

        <!-- Edit Form -->
        <form
          v-if="editing"
          class="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
          @submit.prevent="submitEdit"
        >
          <div class="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <h2 class="text-base font-semibold text-slate-900 dark:text-slate-100">编辑任务</h2>
            <button
              type="button"
              class="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
              @click="editing = false"
            >
              取消
            </button>
          </div>

          <div class="space-y-4">
            <label class="block space-y-1.5">
              <span class="block text-xs font-medium text-slate-600 dark:text-slate-400">标题</span>
              <input
                v-model="editTitle"
                type="text"
                required
                maxlength="500"
                class="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors"
              />
            </label>

            <label class="block space-y-1.5">
              <span class="block text-xs font-medium text-slate-600 dark:text-slate-400">说明</span>
              <textarea
                v-model="editDescription"
                rows="3"
                class="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors resize-y"
              />
            </label>

            <TaskTagInput v-model="editTags" v-model:draft="editTagDraft" />

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label class="block space-y-1.5">
                <span class="block text-xs font-medium text-slate-600 dark:text-slate-400">状态</span>
                <div class="relative">
                  <select
                    v-model="editStatus"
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
                    v-model="editPriority"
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
            </div>

            <label class="block space-y-1.5">
              <span class="block text-xs font-medium text-slate-600 dark:text-slate-400">本次进展说明（必填）</span>
              <input
                v-model="editMessage"
                type="text"
                required
                placeholder="记录本次修改原因或阶段进展"
                class="w-full h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-600/20 transition-colors"
              />
            </label>
          </div>

          <div class="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              :disabled="saving"
              class="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              @click="editing = false"
            >
              取消
            </button>
            <button
              type="submit"
              :disabled="saving"
              class="h-10 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-55 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              {{ saving ? '保存中…' : '保存更改' }}
            </button>
          </div>
        </form>
      </div>

      <!-- Right Sidebar Column: Progress History Timeline -->
      <aside class="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div class="flex items-baseline justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <h2 class="text-sm font-semibold text-slate-900 dark:text-slate-100">进展历史</h2>
          <span class="text-xs text-slate-400 dark:text-slate-500">
            <span class="font-mono tabular-nums">{{ data.updates.length }}</span> 条记录
          </span>
        </div>

        <ol
          v-if="data.updates.length"
          class="mt-5 list-none m-0 p-0 space-y-5 border-l border-slate-200 dark:border-slate-800 pl-4"
        >
          <li v-for="item in data.updates" :key="item.id" class="space-y-1">
            <time class="block text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
              {{ formatTaskTime(item.createdAt) }}
            </time>
            <p class="m-0 text-sm text-slate-800 dark:text-slate-200 leading-relaxed break-words">
              {{ item.message }}
            </p>
            <p
              v-if="item.status"
              class="m-0 text-xs font-medium"
              :class="statusTextClass(item.status)"
            >
              状态：{{ statusLabel(item.status) }}
            </p>
          </li>
        </ol>
        <p v-else class="mt-5 text-xs text-slate-400 dark:text-slate-500">
          暂无进展记录
        </p>
      </aside>
    </div>
  </div>
</template>
