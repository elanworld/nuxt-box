import {
  activateFocusTarget,
  dismissFocusPanel,
  isCadenceEligibleStatus,
  readStoredFocusState,
  terminateFocusTarget,
  updateStoredFocusTitle,
  type CadenceFocusTarget,
} from '../cadence/utils/timerPersistence'

export type { CadenceFocusTarget }

type ValidCadenceTask = CadenceFocusTarget & { status: string }

export function useCadenceFocusState() {
  const cadenceTarget = useState<CadenceFocusTarget | null>('task_library_cadence_target', () => null)
  const cadencePanelOpen = useState<boolean>('task_library_cadence_panel_open', () => false)
  const cadenceSyncVersion = useState<number>('task_library_cadence_sync_version', () => 0)
  const cadenceExternalPauseVersion = useState<number>('task_library_cadence_pause_version', () => 0)

  const inFocus = computed(() => cadenceTarget.value !== null && cadencePanelOpen.value)

  function setCadenceTarget(target: CadenceFocusTarget, resetTimer = false) {
    activateFocusTarget(cadenceTarget.value?.id ?? null, target, resetTimer)
    cadenceTarget.value = { id: target.id, title: target.title }
    cadencePanelOpen.value = true
  }

  function hideCadencePanel() {
    dismissFocusPanel(cadenceTarget.value)
    cadencePanelOpen.value = false
  }

  function clearCadenceTarget(onlyIfTaskId?: string) {
    if (!terminateFocusTarget(cadenceTarget.value?.id ?? null, onlyIfTaskId)) return
    cadencePanelOpen.value = false
    cadenceTarget.value = null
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

    if (cadenceTarget.value) {
      cadenceTarget.value = { id: task.id, title: task.title }
    }
    updateStoredFocusTitle(cadenceTarget.value, cadencePanelOpen.value, task.title)

    if (options?.pauseTimerIfPaused && task.status === 'paused') {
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
      if (!isCadenceEligibleStatus(matched.status)) {
        clearCadenceTarget(saved.id)
        return null
      }
      const isInitialBind = cadenceTarget.value?.id !== matched.id
      cadenceTarget.value = { id: matched.id, title: matched.title }
      if (isInitialBind) {
        cadencePanelOpen.value = saved.open
      }
      updateStoredFocusTitle(cadenceTarget.value, cadencePanelOpen.value, matched.title)
      return cadenceTarget.value
    }

    if (options?.authoritativeActiveList) {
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
    cadencePanelOpen,
    inFocus,
    cadenceSyncVersion,
    cadenceExternalPauseVersion,
    setCadenceTarget,
    hideCadencePanel,
    clearCadenceTarget,
    syncCadenceTaskChange,
    restoreCadenceTarget,
    notifyCadenceTaskSynced,
  }
}
