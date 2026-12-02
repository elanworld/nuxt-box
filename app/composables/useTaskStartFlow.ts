import { useTaskWriter } from './useTaskWriter'
import { useCadenceFocusState } from './useCadenceFocusState'

export type StartableTask = {
  id: string
  title: string
  status: string
}

export function useTaskStartFlow(onAfterStart?: () => void | Promise<void>) {
  const { updateTask, saving } = useTaskWriter()
  const { cadenceTarget, setCadenceTarget, clearCadenceTarget, restoreCadenceTarget } = useCadenceFocusState()
  const actionError = ref('')

  async function markStarted(taskId: string) {
    await updateTask(taskId, {
      status: 'doing',
      message: '已开始',
    })
  }

  async function openStartModal(task: StartableTask) {
    if (task.status !== 'todo' || saving.value) return
    actionError.value = ''
    saving.value = true
    try {
      await markStarted(task.id)
      setCadenceTarget({ id: task.id, title: task.title }, true)
      await onAfterStart?.()
    } catch (e) {
      actionError.value = e instanceof Error ? e.message : '开始失败'
    } finally {
      saving.value = false
    }
  }

  function openFocus(task: StartableTask) {
    if ((task.status !== 'doing' && task.status !== 'paused') || saving.value) return
    actionError.value = ''
    setCadenceTarget({ id: task.id, title: task.title })
  }

  function closeCadence() {
    clearCadenceTarget()
  }

  return {
    cadenceTarget,
    restoreCadenceTarget,
    actionError,
    saving,
    openStartModal,
    openFocus,
    closeCadence,
  }
}
