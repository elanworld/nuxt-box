export type CadenceFocusTarget = {
  id: string
  title: string
}

export function useCadenceFocusState() {
  const cadenceTarget = useState<CadenceFocusTarget | null>('task_library_cadence_target', () => null)
  const inFocus = computed(() => cadenceTarget.value !== null)

  function setCadenceTarget(target: CadenceFocusTarget) {
    cadenceTarget.value = target
  }

  function clearCadenceTarget() {
    cadenceTarget.value = null
  }

  return { cadenceTarget, inFocus, setCadenceTarget, clearCadenceTarget }
}