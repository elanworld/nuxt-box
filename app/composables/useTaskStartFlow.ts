import { useTaskWriter } from './useTaskWriter'

export type StartableTask = {
  id: string
  title: string
  status: string
}

export function useTaskStartFlow(onAfterStart?: () => void | Promise<void>) {
  const { updateTask, saving } = useTaskWriter()
  const cadenceTarget = ref<{ id: string; title: string } | null>(null)
  const actionError = ref('')

  async function markStarted(taskId: string) {
    await updateTask(taskId, {
      status: 'doing',
      message: '已开始',
    })
  }

  /** 节律开关开着时点「开始」：直接进行中 + 展开番茄计时，不弹二选一。 */
  async function openStartModal(task: StartableTask) {
    if (task.status !== 'todo' || saving.value) return
    actionError.value = ''
    saving.value = true
    try {
      await markStarted(task.id)
      cadenceTarget.value = { id: task.id, title: task.title }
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
    cadenceTarget,
    actionError,
    saving,
    openStartModal,
    closeCadence,
  }
}