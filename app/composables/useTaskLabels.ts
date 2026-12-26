export const taskStatusOptions = [
  { value: 'todo', label: '待办' },
  { value: 'doing', label: '进行中' },
  { value: 'paused', label: '暂停' },
  { value: 'done', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
] as const

export const taskPriorityOptions = [
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' },
] as const

export function statusLabel(status: string | null) {
  if (!status) return ''
  const found = taskStatusOptions.find((o) => o.value === status)
  return found?.label ?? status
}

export function priorityLabel(priority: string | null) {
  if (!priority) return '中'
  const found = taskPriorityOptions.find((o) => o.value === priority)
  return found?.label ?? priority
}

export function statusTextClass(status: string | null): string {
  switch (status) {
    case 'todo':
      return 'text-amber-700 dark:text-amber-400'
    case 'doing':
      return 'text-blue-700 dark:text-blue-400'
    case 'paused':
      return 'text-violet-700 dark:text-violet-400'
    case 'done':
      return 'text-emerald-700 dark:text-emerald-400'
    case 'cancelled':
      return 'text-slate-500 dark:text-slate-400'
    default:
      return 'text-slate-600 dark:text-slate-400'
  }
}

export function priorityTextClass(priority: string | null): string {
  switch (priority) {
    case 'high':
      return 'text-rose-700 dark:text-rose-400 font-medium'
    case 'low':
      return 'text-slate-400 dark:text-slate-500'
    default:
      return 'text-slate-600 dark:text-slate-400'
  }
}

export function formatTaskTime(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}