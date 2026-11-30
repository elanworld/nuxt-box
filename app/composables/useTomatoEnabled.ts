const STORAGE_KEY = 'task_library_tomato_enabled'

export function useTomatoEnabled() {
  const enabled = useState<boolean>('task_library_tomato_enabled', () => false)

  const read = () => {
    if (!import.meta.client) return
    enabled.value = localStorage.getItem(STORAGE_KEY) === '1'
  }

  const setEnabled = (next: boolean) => {
    if (!import.meta.client) return
    localStorage.setItem(STORAGE_KEY, next ? '1' : '0')
    enabled.value = next
  }

  onMounted(read)

  return { enabled, setEnabled, read }
}