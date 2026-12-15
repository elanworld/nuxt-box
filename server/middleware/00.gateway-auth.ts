import { createError, defineEventHandler, sendRedirect } from 'h3'
import { decideGatewayAuth } from '../utils/gateway-auth'

export default defineEventHandler(async (event) => {
  const decision = await decideGatewayAuth(event)
  if (decision.action === 'pass' || decision.action === 'authorized') return
  if (decision.action === 'redirect') return sendRedirect(event, decision.location, 302)
  throw createError({ statusCode: decision.statusCode, statusMessage: decision.statusMessage })
})
