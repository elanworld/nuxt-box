import { readBody } from 'h3'
import { isTaskPriority, isTaskStatus, normalizeTaskTags, updateTask } from '../../../utils/task-helpers'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Missing task id' })
  }

  const body = await readBody<{
    status?: string
    message?: string
    title?: string
    description?: string | null
    tags?: unknown
    priority?: string
  }>(event)

  if (!body?.message) {
    throw createError({ statusCode: 400, statusMessage: 'message is required' })
  }
  if (body.status !== undefined && !isTaskStatus(body.status)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid status' })
  }
  if (body.priority !== undefined && !isTaskPriority(body.priority)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid priority' })
  }

  return updateTask(event, id, {
    tags: normalizeTaskTags(body.tags),
    status: body.status,
    priority: body.priority,
    message: body.message,
    title: body.title,
    description: body.description,
  })
})