import { readBody } from 'h3'
import { createTask, isTaskPriority, isTaskStatus, normalizeTaskTags } from '../../../utils/task-helpers'

export default defineEventHandler(async (event) => {
  const body = await readBody<{
    title?: string
    description?: string | null
    status?: string
    message?: string
    tags?: unknown
    priority?: string
  }>(event)

  if (!body?.title) {
    throw createError({ statusCode: 400, statusMessage: 'title is required' })
  }
  if (body.status !== undefined && !isTaskStatus(body.status)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid status' })
  }
  if (body.priority !== undefined && !isTaskPriority(body.priority)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid priority' })
  }

  return createTask(event, {
    title: body.title,
    description: body.description,
    status: body.status,
    priority: body.priority,
    message: body.message,
    tags: normalizeTaskTags(body.tags),
  })
})