import {
  createError,
  defineEventHandler,
  getHeader,
  getRequestURL,
  sendRedirect,
  setResponseHeader,
} from 'h3'
import { getAppBaseUrl, getAppEntryUrl } from '../utils/config'
import { evaluateGatewayRequest, GATEWAY_AUTH_HEADER } from '../utils/gateway-auth'

export default defineEventHandler(async (event) => {
  const url = getRequestURL(event)
  const decision = await evaluateGatewayRequest({
    method: event.method || 'GET',
    pathname: url.pathname,
    baseUrl: getAppBaseUrl(),
    headerValue: getHeader(event, GATEWAY_AUTH_HEADER),
    appEntryUrl: getAppEntryUrl(),
  })

  if (decision.action === 'allow') {
    if (decision.auth) {
      event.context.gatewayAuth = decision.auth
    }
    if (decision.permission !== undefined) {
      event.context.apiPermission = decision.permission
    }
    return
  }

  setResponseHeader(event, 'Cache-Control', 'no-store')

  if (decision.action === 'redirect') {
    return sendRedirect(event, decision.location, decision.statusCode)
  }

  throw createError({
    statusCode: decision.statusCode,
    statusMessage: decision.message,
    data: {
      code: decision.code,
    },
  })
})
