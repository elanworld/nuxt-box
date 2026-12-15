import { createError, type H3Event } from 'h3'
import { and, eq, desc, inArray, sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import {
  tasks,
  taskUpdates,
  taskStatuses,
  taskPriorities,
  type TaskStatus,
  type TaskPriority,
} from '../database/schema'
import { useAppDb } from './db'

let lastTimestampMs = 0

function nextMonotonicDate(): Date {
  const now = Date.now()
  const next = now > lastTimestampMs ? now : lastTimestampMs + 1
  lastTimestampMs = next
  return new Date(next)
}

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && (taskStatuses as readonly string[]).includes(value)
}

export function isTaskPriority(value: unknown): value is TaskPriority {
  return typeof value === 'string' && (taskPriorities as readonly string[]).includes(value)
}

export function normalizeTaskTags(value: unknown): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.some((tag) => typeof tag !== 'string' || !tag.trim() || /[\r\n]/.test(tag))) {
    throw createError({ statusCode: 400, statusMessage: 'tags must be an array of non-empty single-line strings' })
  }
  return [...new Set(value.map((tag: string) => tag.trim()))]
}

export async function listTasks(event: H3Event, statusFilter?: TaskStatus | 'active' | 'all', tag?: string) {
  const db = await useAppDb(event)
  let statusClause
  if (statusFilter === 'active' || statusFilter === undefined) {
    statusClause = inArray(tasks.status, ['todo', 'doing', 'paused'])
  } else if (statusFilter === 'all') {
    statusClause = undefined
  } else {
    statusClause = eq(tasks.status, statusFilter)
  }

  const tagClause = tag === undefined
    ? undefined
    : sql`exists (
        select 1 from jsonb_array_elements_text(${tasks.tags}) as task_tag(value)
        where task_tag.value = ${tag}
      )`

  const rows = await db
    .select()
    .from(tasks)
    .where(and(statusClause, tagClause))
    .orderBy(desc(tasks.updatedAt), desc(tasks.id))

  return rows
}

export async function getTaskWithUpdates(event: H3Event, taskId: string) {
  const db = await useAppDb(event)
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1)
  if (!task) {
    return null
  }
  const updates = await db
    .select()
    .from(taskUpdates)
    .where(eq(taskUpdates.taskId, taskId))
    .orderBy(desc(taskUpdates.createdAt), desc(taskUpdates.id))
  return { task, updates }
}

export async function createTask(
  event: H3Event,
  input: {
    title: string
    description?: string | null
    status?: TaskStatus
    priority?: TaskPriority
    message?: string
    tags?: string[]
  },
) {
  const db = await useAppDb(event)
  const now = nextMonotonicDate()
  const id = nanoid()
  const status = input.status ?? 'todo'
  const priority = input.priority ?? 'medium'
  if (!isTaskPriority(priority)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid priority' })
  }
  const title = input.title.trim()
  if (!title) {
    throw createError({ statusCode: 400, statusMessage: 'title is required' })
  }

  const updateMessage = input.message?.trim() || '任务已创建'

  await db.transaction(async (tx) => {
    await tx.insert(tasks).values({
      id,
      title,
      description: input.description?.trim() || null,
      status,
      priority,
      tags: input.tags ?? [],
      createdAt: now,
      updatedAt: now,
    })

    await tx.insert(taskUpdates).values({
      id: nanoid(),
      taskId: id,
      status,
      message: updateMessage,
      createdAt: now,
    })
  })

  return getTaskWithUpdates(event, id)
}

export async function updateTask(
  event: H3Event,
  taskId: string,
  input: {
    status?: TaskStatus
    priority?: TaskPriority
    message: string
    title?: string
    description?: string | null
    tags?: string[]
  },
) {
  const db = await useAppDb(event)
  const now = nextMonotonicDate()
  const message = input.message.trim()
  if (!message) {
    throw createError({ statusCode: 400, statusMessage: 'message is required' })
  }

  const existing = await getTaskWithUpdates(event, taskId)
  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Task not found' })
  }

  const patch: Partial<typeof tasks.$inferInsert> = { updatedAt: now }
  if (input.title !== undefined) {
    const title = input.title.trim()
    if (!title) {
      throw createError({ statusCode: 400, statusMessage: 'title cannot be empty' })
    }
    patch.title = title
  }
  if (input.description !== undefined) {
    patch.description = input.description?.trim() || null
  }
  if (input.tags !== undefined) {
    patch.tags = input.tags
  }
  if (input.status !== undefined) {
    patch.status = input.status
  }
  if (input.priority !== undefined) {
    if (!isTaskPriority(input.priority)) {
      throw createError({ statusCode: 400, statusMessage: 'invalid priority' })
    }
    patch.priority = input.priority
  }

  await db.transaction(async (tx) => {
    await tx.update(tasks).set(patch).where(eq(tasks.id, taskId))
    await tx.insert(taskUpdates).values({
      id: nanoid(),
      taskId,
      status: input.status ?? existing.task.status,
      message,
      createdAt: now,
    })
  })

  return getTaskWithUpdates(event, taskId)
}

export async function deleteTask(event: H3Event, taskId: string) {
  const db = await useAppDb(event)
  const existing = await getTaskWithUpdates(event, taskId)
  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'Task not found' })
  }
  await db.delete(tasks).where(eq(tasks.id, taskId))
  return { ok: true, id: taskId }
}