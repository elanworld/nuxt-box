<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'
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
  cadenceAutoStartVersion,
  consumePendingAutoStart,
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

watch(cadenceAutoStartVersion, () => {
  if (workspaceRef.value?.isReady() && consumePendingAutoStart(props.libraryTaskId)) {
    workspaceRef.value.startTimer()
  }
})

function shouldAutoStartOnReady() {
  return consumePendingAutoStart(props.libraryTaskId)
}

function onLibraryFocusStart() {
  const taskId = props.libraryTaskId
  return enqueueCadenceTaskSync(taskId, async () => {
    if (cadenceTarget.value?.id !== taskId) return
    const currentStatus = cadenceTargetStatus.value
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
    if (cadenceTarget.value?.id !== taskId) return
    const currentStatus = cadenceTargetStatus.value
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
  <section class="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
    <header class="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
      <div class="min-w-0">
        <p class="text-xs font-medium text-slate-500 dark:text-slate-400">正在专注</p>
        <h2 class="mt-0.5 text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
          {{ libraryTaskTitle }}
        </h2>
      </div>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        @click="emit('close')"
      >
        <ArrowLeft class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>返回任务库</span>
      </button>
    </header>

    <p v-if="syncError" class="px-5 pt-4 text-sm text-rose-600 dark:text-rose-400" role="alert">
      {{ syncError }}
    </p>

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
        :should-auto-start-on-ready="shouldAutoStartOnReady"
      />
      <div v-else class="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        正在准备节律工作台…
      </div>
    </ClientOnly>
  </section>
</template>
