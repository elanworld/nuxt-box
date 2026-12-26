import { useTaskWriter } from './useTaskWriter'
import { useCadenceFocusState, waitForPendingCadenceSync } from './useCadenceFocusState'
import { readStoredFocusState } from '../cadence/utils/timerPersistence'

export type StartableTask = {
  id: string
  title: string
  status: string
}

export function useTaskStartFlow(onAfterStart?: () => void | Promise<void>) {
  const { updateTask, saving } = useTaskWriter()
  const requestFetch = useRequestFetch()
  const {
    cadenceTarget,
    inFocus,
    cadenceSyncVersion,
    cadenceMutationVersion,
    markCadenceMutation,
    setCadenceTarget,
    hideCadencePanel,
    clearCadenceTarget,
    pauseActiveTimerSilently,
    syncCadenceTaskChange,
    restoreCadenceTarget,
  } = useCadenceFocusState()
  const actionError = ref('')

  async function markStarted(taskId: string) {
    markCadenceMutation()
    await updateTask(taskId, {
      status: 'doing',
      message: '已开始',
    })
  }

  async function pausePreviousFocusIfNeeded(
    nextTaskId: string,
  ): Promise<{ id: string; title: string } | null> {
    const previousId = cadenceTarget.value?.id ?? readStoredFocusState()?.id
    if (!previousId || previousId === nextTaskId) return null

    pauseActiveTimerSilently(previousId)
    await waitForPendingCadenceSync(previousId)

    try {
      const detail = await requestFetch<{ task?: { id: string; title: string; status: string } }>(
        `/api/tasks/${previousId}`,
      )
      if (detail?.task?.status === 'doing') {
        markCadenceMutation()
        await updateTask(previousId, {
          status: 'paused',
          message: '切换专注任务，暂停',
        })
        return { id: previousId, title: detail.task.title }
      }
    } catch (err: unknown) {
      const statusCode = (err as { statusCode?: number; status?: number })?.statusCode
        ?? (err as { status?: number })?.status
      if (statusCode !== 404) {
        throw err
      }
    }
    return null
  }

  async function openStartModal(task: StartableTask) {
    if (task.status !== 'todo' || saving.value) return
    actionError.value = ''
    saving.value = true
    let switchedPausedPrevious: { id: string; title: string } | null = null
    try {
      switchedPausedPrevious = await pausePreviousFocusIfNeeded(task.id)
      await markStarted(task.id)
      setCadenceTarget({ id: task.id, title: task.title, status: 'doing' }, true, { autoStart: true })
      await onAfterStart?.()
    } catch (e) {
      if (switchedPausedPrevious) {
        syncCadenceTaskChange(
          { id: switchedPausedPrevious.id, title: switchedPausedPrevious.title, status: 'paused' },
          { pauseTimerIfPaused: true },
        )
        await onAfterStart?.()
      }
      actionError.value = e instanceof Error ? e.message : '开始失败'
    } finally {
      saving.value = false
    }
  }

  async function openFocus(task: StartableTask) {
    if ((task.status !== 'doing' && task.status !== 'paused') || saving.value) return
    actionError.value = ''
    saving.value = true
    let switchedPausedPrevious: { id: string; title: string } | null = null
    try {
      switchedPausedPrevious = await pausePreviousFocusIfNeeded(task.id)
      setCadenceTarget({ id: task.id, title: task.title, status: task.status }, false, { autoStart: true })
      if (switchedPausedPrevious) {
        await onAfterStart?.()
      }
    } catch (e) {
      actionError.value = e instanceof Error ? e.message : '进入专注失败'
    } finally {
      saving.value = false
    }
  }

  function closeCadence() {
    hideCadencePanel()
  }

  return {
    cadenceTarget,
    inFocus,
    cadenceSyncVersion,
    cadenceMutationVersion,
    restoreCadenceTarget,
    syncCadenceTaskChange,
    clearCadenceTarget,
    actionError,
    saving,
    openStartModal,
    openFocus,
    closeCadence,
  }
}
