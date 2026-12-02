import {
  clearTimerSnapshot,
  TASK_LIBRARY_TIMER_STORAGE_KEY,
} from '../cadence/utils/timerPersistence'

export type CadenceFocusTarget = {
  id: string
  title: string
}

const TARGET_STORAGE_KEY = 'task_library_cadence_target_v1'

type ValidCadenceTask = CadenceFocusTarget & { status: string }

export function useCadenceFocusState() {
  const cadenceTarget = useState<CadenceFocusTarget | null>('task_library_cadence_target', () => null)
  const inFocus = computed(() => cadenceTarget.value !== null)

  function setCadenceTarget(target: CadenceFocusTarget, resetTimer = false) {
    if (typeof window !== 'undefined') {
      const previous = readStoredTarget()
      try {
        if (resetTimer || previous?.id !== target.id) {
          clearTimerSnapshot(TASK_LIBRARY_TIMER_STORAGE_KEY)
        }
        window.localStorage.setItem(TARGET_STORAGE_KEY, JSON.stringify(target))
      } catch {
        // Keep the in-memory target usable when browser storage is unavailable.
      }
    }
    cadenceTarget.value = target
  }

  function clearCadenceTarget() {
    cadenceTarget.value = null
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(TARGET_STORAGE_KEY)
        clearTimerSnapshot(TASK_LIBRARY_TIMER_STORAGE_KEY)
      } catch {
        // Keep the in-memory target clear when browser storage is unavailable.
      }
    }
  }

  function restoreCadenceTarget(tasks: ValidCadenceTask[]) {
    const saved = readStoredTarget()
    const task = saved && tasks.find((item) =>
      item.id === saved.id && (item.status === 'doing' || item.status === 'paused'),
    )
    if (!task) {
      clearCadenceTarget()
      return null
    }
    cadenceTarget.value = { id: task.id, title: task.title }
    return cadenceTarget.value
  }

  function readStoredTarget(): CadenceFocusTarget | null {
    if (typeof window === 'undefined') return null
    try {
      const value: unknown = JSON.parse(window.localStorage.getItem(TARGET_STORAGE_KEY) ?? 'null')
      if (!value || typeof value !== 'object') return null
      const target = value as Partial<CadenceFocusTarget>
      if (typeof target.id !== 'string' || typeof target.title !== 'string') return null
      return { id: target.id, title: target.title }
    } catch {
      return null
    }
  }

  return { cadenceTarget, inFocus, setCadenceTarget, clearCadenceTarget, restoreCadenceTarget }
}
