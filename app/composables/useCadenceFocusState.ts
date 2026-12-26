import {
  activateFocusTarget,
  dismissFocusPanel,
  isCadenceEligibleStatus,
  pauseStoredTimerSnapshot,
  readStoredFocusState,
  terminateFocusTarget,
  updateStoredFocusTitle,
  type CadenceFocusTarget,
} from '../cadence/utils/timerPersistence'

export type { CadenceFocusTarget }

type ValidCadenceTask = CadenceFocusTarget & { status: string }

const pendingTaskSyncs = new Map<string, Promise<void>>()

export function enqueueCadenceTaskSync(taskId: string, fn: () => Promise<void>): Promise<void> {
  const previous = pendingTaskSyncs.get(taskId) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(fn)
  pendingTaskSyncs.set(taskId, next)
  return next.finally(() => {
    if (pendingTaskSyncs.get(taskId) === next) {
      pendingTaskSyncs.delete(taskId)
    }
  })
}

export async function waitForPendingCadenceSync(taskId: string): Promise<void> {
  const pending = pendingTaskSyncs.get(taskId)
  if (!pending) return
  try {
    await pending
  } catch {
    // Sync errors are handled by the caller that enqueued the update.
  }
}

export function useCadenceFocusState() {
  const cadenceTarget = useState<CadenceFocusTarget | null>('task_library_cadence_target', () => null)
  const cadenceTargetStatus = useState<string | null>('task_library_cadence_target_status', () => null)
  const cadencePanelOpen = useState<boolean>('task_library_cadence_panel_open', () => false)
  const cadenceSyncVersion = useState<number>('task_library_cadence_sync_version', () => 0)
  const cadenceMutationVersion = useState<number>('task_library_cadence_mutation_version', () => 0)
  const cadenceExternalPauseVersion = useState<number>('task_library_cadence_pause_version', () => 0)
  const cadenceAutoStartVersion = useState<number>('task_library_cadence_autostart_version', () => 0)
  const cadencePendingAutoStartTaskId = useState<string | null>('task_library_cadence_autostart_task_id', () => null)

  const inFocus = computed(() => cadenceTarget.value !== null && cadencePanelOpen.value)

  function markCadenceMutation() {
    cadenceMutationVersion.value += 1
  }

  function consumePendingAutoStart(taskId: string): boolean {
    if (cadencePendingAutoStartTaskId.value !== taskId) return false
    cadencePendingAutoStartTaskId.value = null
    return true
  }

  function setCadenceTarget(
    target: CadenceFocusTarget & { status?: string },
    resetTimer = false,
    options?: { autoStart?: boolean },
  ) {
    activateFocusTarget(cadenceTarget.value?.id ?? null, target, resetTimer)
    cadenceTarget.value = { id: target.id, title: target.title }
    cadenceTargetStatus.value = target.status ?? null
    if (target.status === 'paused' && !resetTimer) {
      pauseStoredTimerSnapshot(target.id, Date.now())
    }
    if (options?.autoStart) {
      cadencePendingAutoStartTaskId.value = target.id
      cadenceAutoStartVersion.value += 1
    } else {
      cadencePendingAutoStartTaskId.value = null
    }
    cadencePanelOpen.value = true
  }

  function hideCadencePanel() {
    dismissFocusPanel(cadenceTarget.value)
    cadencePendingAutoStartTaskId.value = null
    cadencePanelOpen.value = false
  }

  function clearCadenceTarget(onlyIfTaskId?: string) {
    if (!terminateFocusTarget(cadenceTarget.value?.id ?? null, onlyIfTaskId)) return
    cadencePendingAutoStartTaskId.value = null
    cadencePanelOpen.value = false
    cadenceTarget.value = null
    cadenceTargetStatus.value = null
  }

  function pauseActiveTimerSilently(onlyIfTaskId?: string) {
    const activeId = cadenceTarget.value?.id ?? readStoredFocusState()?.id
    if (!activeId) return
    if (onlyIfTaskId !== undefined && activeId !== onlyIfTaskId) return
    pauseStoredTimerSnapshot(activeId, Date.now())
    if (cadenceTarget.value?.id === activeId) {
      cadenceExternalPauseVersion.value += 1
    }
  }

  function syncCadenceTaskChange(
    task: ValidCadenceTask,
    options?: { pauseTimerIfPaused?: boolean },
  ) {
    const activeId = cadenceTarget.value?.id ?? readStoredFocusState()?.id
    if (!activeId || activeId !== task.id) return

    if (!isCadenceEligibleStatus(task.status)) {
      clearCadenceTarget(task.id)
      return
    }

    if (cadenceTarget.value?.id === task.id) {
      cadenceTarget.value = { id: task.id, title: task.title }
      cadenceTargetStatus.value = task.status
    }
    updateStoredFocusTitle(cadenceTarget.value, cadencePanelOpen.value, task.title)

    if (options?.pauseTimerIfPaused && task.status === 'paused') {
      pauseStoredTimerSnapshot(task.id, Date.now())
      cadenceExternalPauseVersion.value += 1
    }
  }

  function restoreCadenceTarget(
    tasks: ValidCadenceTask[],
    options?: { authoritativeActiveList?: boolean },
  ) {
    const saved = readStoredFocusState()
    if (!saved) {
      if (cadenceTarget.value) clearCadenceTarget()
      return null
    }

    const matched = tasks.find((item) => item.id === saved.id)
    if (matched) {
      if (pendingTaskSyncs.has(matched.id)) {
        return cadenceTarget.value
      }
      if (!isCadenceEligibleStatus(matched.status)) {
        clearCadenceTarget(saved.id)
        return null
      }
      const isInitialBind = cadenceTarget.value?.id !== matched.id
      cadenceTarget.value = { id: matched.id, title: matched.title }
      cadenceTargetStatus.value = matched.status
      if (isInitialBind) {
        cadencePanelOpen.value = saved.open
      }
      updateStoredFocusTitle(cadenceTarget.value, cadencePanelOpen.value, matched.title)
      if (matched.status === 'paused') {
        pauseStoredTimerSnapshot(matched.id, Date.now())
        if (!isInitialBind) {
          cadenceExternalPauseVersion.value += 1
        }
      }
      return cadenceTarget.value
    }

    if (options?.authoritativeActiveList && !pendingTaskSyncs.has(saved.id)) {
      clearCadenceTarget(saved.id)
      return null
    }

    return cadenceTarget.value
  }

  function notifyCadenceTaskSynced() {
    cadenceSyncVersion.value += 1
  }

  return {
    cadenceTarget,
    cadenceTargetStatus,
    cadencePanelOpen,
    inFocus,
    cadenceSyncVersion,
    cadenceMutationVersion,
    cadenceExternalPauseVersion,
    cadenceAutoStartVersion,
    markCadenceMutation,
    consumePendingAutoStart,
    setCadenceTarget,
    hideCadencePanel,
    clearCadenceTarget,
    pauseActiveTimerSilently,
    syncCadenceTaskChange,
    restoreCadenceTarget,
    notifyCadenceTaskSynced,
  }
}
