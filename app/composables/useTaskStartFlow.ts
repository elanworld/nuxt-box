import { useTaskWriter } from './useTaskWriter'

export type StartableTask = {
  id: string
  title: string
  status: string
}

export function useTaskStartFlow(onAfterStart?: () => void | Promise<void>) {
  const { updateTask, saving } = useTaskWriter()
  const modalOpen = ref(false)
  const pendingTask = ref<StartableTask | null>(null)
  const cadenceTarget = ref<{ id: string; title: string } | null>(null)
  const actionError = ref('')

  function openStartModal(task: StartableTask) {
    if (task.status !== 'todo') return
    pendingTask.value = task
    actionError.value = ''
    modalOpen.value = true
  }

  function closeModal() {
    modalOpen.value = false
    pendingTask.value = null
  }

  async function markStarted(taskId: string) {
    await updateTask(taskId, {
      status: 'doing',
      message: '已开始',
    })
  }

  async function confirmLibraryOnly() {
    const task = pendingTask.value
    if (!task || saving.value) return
    actionError.value = ''
    saving.value = true
    try {
      await markStarted(task.id)
      closeModal()
      await onAfterStart?.()
    } catch (e) {
      actionError.value = e instanceof Error ? e.message : '开始失败'
    } finally {
      saving.value = false
    }
  }

  async function confirmTomato() {
    const task = pendingTask.value
    if (!task || saving.value) return
    actionError.value = ''
    saving.value = true
    try {
      await markStarted(task.id)
      cadenceTarget.value = { id: task.id, title: task.title }
      closeModal()
      await onAfterStart?.()
    } catch (e) {
      actionError.value = e instanceof Error ? e.message : '开始失败'
    } finally {
      saving.value = false
    }
  }

  function closeCadence() {
    cadenceTarget.value = null
  }

  return {
    modalOpen,
    pendingTask,
    cadenceTarget,
    actionError,
    saving,
    openStartModal,
    closeModal,
    confirmLibraryOnly,
    confirmTomato,
    closeCadence,
  }
}