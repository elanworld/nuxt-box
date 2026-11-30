import { createCadenceRepository } from '../cadence/services/cadenceRepository'

const LINKS_KEY = 'task_library_links_v1'
const STORAGE_PREFIX = 'task_library_'

export type LibraryCadenceLink = {
  tomatoTaskId: string
  estimatedRounds: number
}

export function readLibraryLinks(): Record<string, LibraryCadenceLink> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(LINKS_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Record<string, LibraryCadenceLink>
  } catch {
    return {}
  }
}

function writeLibraryLinks(links: Record<string, LibraryCadenceLink>) {
  localStorage.setItem(LINKS_KEY, JSON.stringify(links))
}

export async function ensureShadowTask(libraryTaskId: string, title: string): Promise<string> {
  const links = readLibraryLinks()
  const existing = links[libraryTaskId]
  const repo = createCadenceRepository(STORAGE_PREFIX)

  if (existing) {
    const tasks = await repo.getTasks()
    if (tasks.some((t) => t.id === existing.tomatoTaskId)) {
      return existing.tomatoTaskId
    }
  }

  const created = await repo.createTask({
    title,
    category: '任务库',
    estimatedRounds: existing?.estimatedRounds ?? 2,
  })

  links[libraryTaskId] = {
    tomatoTaskId: created.id,
    estimatedRounds: created.estimatedRounds,
  }
  writeLibraryLinks(links)
  return created.id
}

export async function markShadowTaskCompleted(libraryTaskId: string) {
  const links = readLibraryLinks()
  const link = links[libraryTaskId]
  if (!link) return

  const repo = createCadenceRepository(STORAGE_PREFIX)
  await repo.updateTask(link.tomatoTaskId, { completed: true })
}