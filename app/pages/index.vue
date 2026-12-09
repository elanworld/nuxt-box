<script setup lang="ts">
import {
  statusLabel,
  formatTaskTime,
  taskStatusOptions,
  taskPriorityOptions,
  priorityLabel,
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
const tasks = ref<TaskRow[]>([])
const loading = ref(false)
const error = ref('')
const copyFeedback = ref<{ taskId: string; message: string }>()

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
  try {
    await navigator.clipboard.writeText(content)
    copyFeedback.value = { taskId: task.id, message: '已复制' }
  } catch {
    copyFeedback.value = { taskId: task.id, message: '复制失败，请选中文字手动复制' }
  }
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
</script>

<template>
  <section class="panel">
    <div class="toolbar">
      <nav class="tabs" aria-label="任务筛选">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          class="tab"
          :class="{ active: activeTab === tab.key }"
          @click="activeTab = tab.key"
        >
          {{ tab.label }}
        </button>
      </nav>
      <button type="button" class="primary-btn" @click="showCreate = !showCreate">
        {{ showCreate ? '收起' : '新建任务' }}
      </button>
    </div>

    <form v-if="showCreate" class="create-form" @submit.prevent="submitCreate">
      <h2 class="form-title">新建任务</h2>
      <label class="field">
        <span>标题</span>
        <input v-model="createTitle" type="text" required maxlength="500" placeholder="任务标题" />
      </label>
      <label class="field">
        <span>说明（选填）</span>
        <textarea v-model="createDescription" rows="3" placeholder="任务说明" />
      </label>
      <TaskTagInput v-model="createTags" v-model:draft="createTagDraft" />
      <label class="field">
        <span>状态</span>
        <select v-model="createStatus">
          <option v-for="opt in taskStatusOptions" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </select>
      </label>
      <label class="field">
        <span>重要等级</span>
        <select v-model="createPriority">
          <option v-for="opt in taskPriorityOptions" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </select>
      </label>
      <label class="field">
        <span>首条进展说明</span>
        <input v-model="createMessage" type="text" placeholder="默认：任务已创建" />
      </label>
      <p v-if="actionError" class="state error" role="alert">{{ actionError }}</p>
      <button type="submit" class="primary-btn" :disabled="saving">
        {{ saving ? '提交中…' : '创建' }}
      </button>
    </form>

    <p v-if="loading" class="state">加载中…</p>
    <p v-else-if="error" class="state error">{{ error }}</p>
    <p v-else-if="tasks.length === 0" class="state">暂无任务</p>

    <ul v-else class="task-list">
      <li v-for="task in tasks" :key="task.id">
        <article class="task-card" :data-priority="task.priority || 'medium'">
          <div class="row">
            <h2><NuxtLink :to="`/tasks/${task.id}`">{{ task.title }}</NuxtLink></h2>
            <span class="priority-pill">{{ priorityLabel(task.priority) }}</span>
            <span class="badge" :data-status="task.status">{{ statusLabel(task.status) }}</span>
          </div>
          <p class="desc">{{ task.description || '暂无描述' }}</p>
          <ul v-if="task.tags.length" class="task-tags" aria-label="任务标签">
            <li v-for="tag in task.tags" :key="tag" class="badge">{{ tag }}</li>
          </ul>
          <div class="task-footer">
            <p class="meta">更新于 {{ task.updatedAt }}</p>
            <button
              v-if="tomatoEnabled && task.status === 'todo'"
              type="button"
              class="tab start"
              :disabled="startSaving"
              @click="openStartModal(task)"
            >
              开始
            </button>
            <button
              v-else-if="tomatoEnabled && (task.status === 'doing' || task.status === 'paused')"
              type="button"
              class="tab start"
              :disabled="startSaving"
              @click="openFocus(task)"
            >
              专注
            </button>
            <button type="button" class="tab" @click="copyTask(task)">复制</button>
            <span v-if="copyFeedback?.taskId === task.id" class="meta" role="status">
              {{ copyFeedback.message }}
            </span>
          </div>
        </article>
      </li>
    </ul>

    <p v-if="startError" class="state error" role="alert">{{ startError }}</p>
  </section>
</template>

<style scoped>
.panel {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 1rem;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
}

.tabs {
  display: flex;
  gap: 0.5rem;
}

.tab {
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text);
  border-radius: 999px;
  padding: 0.35rem 0.85rem;
  cursor: pointer;
}

.tab.active {
  border-color: var(--accent);
  color: var(--accent);
}

.primary-btn {
  border: 1px solid var(--accent);
  background: var(--accent);
  color: #fff;
  border-radius: 8px;
  padding: 0.4rem 0.9rem;
  cursor: pointer;
  font-size: 0.9rem;
}

.primary-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.create-form {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 1rem;
  margin-bottom: 1rem;
  display: grid;
  gap: 0.75rem;
}

.form-title {
  margin: 0;
  font-size: 1.05rem;
}

.field {
  display: grid;
  gap: 0.35rem;
  font-size: 0.9rem;
}

.field input,
.field textarea,
.field select {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 0.45rem 0.6rem;
  background: transparent;
  color: var(--text);
  font: inherit;
}

.state {
  color: var(--muted);
  margin: 0.5rem 0;
}

.state.error {
  color: #f86a6a;
}

.task-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.75rem;
}

.task-card {
  display: block;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 0.75rem 0.9rem;
  color: inherit;
}

.task-card:hover {
  border-color: var(--accent);
}

.task-card[data-priority='low'] {
  border-left: 3px solid var(--muted);
}

.task-card[data-priority='high'] {
  border-left: 3px solid var(--priority-high);
}

.row {
  align-items: center;
}

.priority-pill {
  font-size: 0.72rem;
  color: var(--muted);
  margin-right: 0.35rem;
}

.tab.start {
  border-color: var(--accent);
  color: var(--accent);
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  align-items: start;
}

h2 {
  margin: 0;
  font-size: 1.05rem;
}

.badge {
  font-size: 0.75rem;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
  border: 1px solid var(--border);
  white-space: nowrap;
}

.badge[data-status='todo'] {
  color: var(--todo);
}
.badge[data-status='doing'] {
  color: var(--doing);
}
.badge[data-status='paused'] {
  color: var(--paused);
}
.badge[data-status='done'] {
  color: var(--done);
}
.badge[data-status='cancelled'] {
  color: var(--cancelled);
}

.task-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  padding: 0;
  margin: 0.5rem 0 0;
  list-style: none;
}

.task-tags .badge {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}

.task-footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.task-footer .meta {
  margin: 0;
}

.desc {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 0.4rem 0 0;
  color: var(--muted);
}

.meta {
  margin: 0.5rem 0 0;
  font-size: 0.82rem;
  color: var(--muted);
}
</style>
