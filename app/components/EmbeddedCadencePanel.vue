<script setup lang="ts">
import CadenceWorkspace from '../cadence/components/CadenceWorkspace.vue'
import type { LibraryEnterPausedPayload } from '../cadence/composables/useCadenceWorkspace'
import { useCadenceFocusState } from '../composables/useCadenceFocusState'
import { ensureShadowTask } from '../composables/useLibraryCadenceLinks'
import { useTaskWriter } from '../composables/useTaskWriter'

const props = withDefaults(defineProps<{
  libraryTaskId: string
  libraryTaskTitle: string
  shortcutsActive?: boolean
}>(), {
  shortcutsActive: true,
})

const emit = defineEmits<{
  close: []
}>()

const { updateTask } = useTaskWriter()
const { notifyCadenceTaskSynced, cadenceExternalPauseVersion } = useCadenceFocusState()
const ready = ref(false)
const tomatoTaskId = ref<string | null>(null)
const workspaceRef = ref<InstanceType<typeof CadenceWorkspace> | null>(null)

const PAUSE_DEDUPE_MS = 2000
let lastPauseWriteMs = 0

onMounted(async () => {
  tomatoTaskId.value = await ensureShadowTask(props.libraryTaskId, props.libraryTaskTitle)
  ready.value = true
})

watch(cadenceExternalPauseVersion, () => {
  workspaceRef.value?.pauseTimer()
})

async function onLibraryFocusStart() {
  try {
    await updateTask(props.libraryTaskId, {
      status: 'doing',
      message: '开始专注',
    })
    notifyCadenceTaskSynced()
  } catch (e) {
    console.error('Failed to sync focus start to task library', e)
  }
}

async function onLibraryEnterPaused(payload: LibraryEnterPausedPayload) {
  const now = Date.now()
  if (now - lastPauseWriteMs < PAUSE_DEDUPE_MS) return
  lastPauseWriteMs = now

  let message = '暂停'
  if (payload.recordedRound && payload.completedRounds != null && payload.durationMinutes != null) {
    message = `完成第 ${payload.completedRounds} 轮专注（${payload.durationMinutes} 分钟），暂停`
  }

  try {
    await updateTask(props.libraryTaskId, {
      status: 'paused',
      message,
    })
    notifyCadenceTaskSynced()
  } catch (e) {
    console.error('Failed to sync pause to task library', e)
  }
}
</script>

<template>
  <section class="cadence-panel">
    <header class="cadence-panel-head">
      <div>
        <h2 class="cadence-panel-title">{{ libraryTaskTitle }}</h2>
      </div>
      <button type="button" class="btn" @click="emit('close')">返回</button>
    </header>
    <ClientOnly>
      <CadenceWorkspace
        v-if="ready && tomatoTaskId"
        ref="workspaceRef"
        embedded
        :show-sidebar="false"
        :manage-document-theme="false"
        :enable-document-title="false"
        :shortcuts-active="shortcutsActive"
        storage-prefix="task_library_"
        initial-section="timer"
        :initial-active-task-id="tomatoTaskId"
        :timer-persistence-task-id="libraryTaskId"
        hide-quick-new-task
        hide-task-add-form
        focus-only
        :on-library-focus-start="onLibraryFocusStart"
        :on-library-enter-paused="onLibraryEnterPaused"
      />
      <p v-else class="state">正在准备节律工作台…</p>
    </ClientOnly>
  </section>
</template>

<style scoped>
.cadence-panel {
  margin-top: 1rem;
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
  background: var(--card);
}

.cadence-panel-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  padding: 0.65rem 1rem;
  border-bottom: 1px solid var(--border);
}

.cadence-panel-title {
  margin: 0;
  font-size: 1rem;
}

.btn {
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text);
  border-radius: 8px;
  padding: 0.35rem 0.75rem;
  cursor: pointer;
}

.state {
  padding: 1rem;
  color: var(--muted);
}
</style>
