<script setup lang="ts">
import CadenceWorkspace from '../cadence/components/CadenceWorkspace.vue'
import type { LibraryEnterPausedPayload } from '../cadence/composables/useCadenceWorkspace'
import { enqueueCadenceTaskSync, useCadenceFocusState } from '../composables/useCadenceFocusState'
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
const {
  cadenceTarget,
  cadenceTargetStatus,
  markCadenceMutation,
  notifyCadenceTaskSynced,
  cadenceExternalPauseVersion,
} = useCadenceFocusState()
const ready = ref(false)
const tomatoTaskId = ref<string | null>(null)
const workspaceRef = ref<InstanceType<typeof CadenceWorkspace> | null>(null)
const syncError = ref('')
let unmounted = false

onMounted(async () => {
  const shadowId = await ensureShadowTask(props.libraryTaskId, props.libraryTaskTitle)
  if (unmounted) return
  tomatoTaskId.value = shadowId
  ready.value = true
})

onUnmounted(() => {
  unmounted = true
})

watch(cadenceExternalPauseVersion, () => {
  workspaceRef.value?.pauseTimer()
})

function onLibraryFocusStart() {
  const taskId = props.libraryTaskId
  return enqueueCadenceTaskSync(taskId, async () => {
    const currentStatus = cadenceTarget.value?.id === taskId ? cadenceTargetStatus.value : null
    if (currentStatus === 'doing') return

    markCadenceMutation()
    syncError.value = ''
    try {
      await updateTask(taskId, {
        status: 'doing',
        message: currentStatus === 'paused' ? '继续专注' : '开始专注',
      })
      if (cadenceTarget.value?.id === taskId) {
        cadenceTargetStatus.value = 'doing'
      }
      notifyCadenceTaskSynced()
    } catch (e) {
      syncError.value = e instanceof Error ? e.message : '同步开始状态失败'
      console.error('Failed to sync focus start to task library', e)
    }
  })
}

function onLibraryEnterPaused(payload: LibraryEnterPausedPayload) {
  const taskId = props.libraryTaskId
  return enqueueCadenceTaskSync(taskId, async () => {
    const currentStatus = cadenceTarget.value?.id === taskId ? cadenceTargetStatus.value : null
    if (!payload.recordedRound && currentStatus === 'paused') return

    let message = '暂停'
    if (payload.recordedRound && payload.completedRounds != null && payload.durationMinutes != null) {
      message = `完成第 ${payload.completedRounds} 轮专注（${payload.durationMinutes} 分钟），暂停`
    }

    markCadenceMutation()
    syncError.value = ''
    try {
      await updateTask(taskId, {
        status: 'paused',
        message,
      })
      if (cadenceTarget.value?.id === taskId) {
        cadenceTargetStatus.value = 'paused'
      }
      notifyCadenceTaskSynced()
    } catch (e) {
      syncError.value = e instanceof Error ? e.message : '同步暂停状态失败'
      console.error('Failed to sync pause to task library', e)
    }
  })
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
    <p v-if="syncError" class="state error" role="alert">{{ syncError }}</p>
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

.state.error {
  margin: 0;
  padding: 0.65rem 1rem 0;
  color: #f86a6a;
}
</style>
