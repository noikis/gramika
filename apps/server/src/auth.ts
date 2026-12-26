import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { fromNodeHeaders } from 'better-auth/node'
import type { FastifyInstance } from 'fastify'
import { INSIGHTS_ERROR_MESSAGES, InsightsFailure } from '@gramota/contracts'
import { HTTP_STATUS } from './http-status'
import type { SqliteDatabase } from './database/sqlite-database'
import './fastify-types'

// Without a secret the server starts with no sign-in at all, which only local development may do.
export function assertAuthConfigured(environment: Record<string, string | undefined>) {
  if (environment.NODE_ENV === 'production' && !environment.BETTER_AUTH_SECRET)
    throw new Error('BETTER_AUTH_SECRET is required in production')
}

export function createAuth(
  database: SqliteDatabase,
  environment: Record<string, string | undefined>,
) {
  const baseURL = environment.BETTER_AUTH_URL?.trim()
  if (!baseURL) throw new Error('BETTER_AUTH_URL is required when authentication is enabled')
  const trustedOrigins = [baseURL, environment.WEB_ORIGIN?.trim()].filter(
    (value): value is string => Boolean(value),
  )
  const allowedEmails = new Set(
    (environment.ALLOWED_EMAILS ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  )

  return betterAuth({
    database: drizzleAdapter(database.drizzle, { provider: 'sqlite' }),
    baseURL,
    secret: environment.BETTER_AUTH_SECRET,
    trustedOrigins,
    session: {
      // TODO:  No MAGIC_NUMBERS, but this is a reasonable default for now. 30 days.
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
    },
    user: { deleteUser: { enabled: true } },
    databaseHooks: {
      user: {
        create: {
          // Runs for email and Google sign-up alike. Existing accounts are not affected.
          before: async (user) => {
            if (allowedEmails.size && !allowedEmails.has(user.email.toLowerCase()))
              throw new APIError('FORBIDDEN', {
                // Google sign-up only redirects with the error when a code is present.
                code: 'SIGNUP_NOT_ALLOWED',
                message: 'Sign-up is not open for this email address.',
              })
          },
        },
      },
    },
    socialProviders: {
      google: {
        clientId: environment.GOOGLE_CLIENT_ID || '',
        clientSecret: environment.GOOGLE_CLIENT_SECRET || '',
      },
    },
  })
}

export function registerAuthRoutes(
  fastify: FastifyInstance,
  auth: ReturnType<typeof createAuth>,
  baseURL: string,
  // Set only when every request comes through a proxy that overwrites this header.
  clientIpHeader?: string,
) {
  fastify.all('/api/auth/*', async (request, reply) => {
    const headers = fromNodeHeaders(request.headers)
    // Better Auth limits sign-in attempts by X-Forwarded-For, which clients can write, so it is
    // replaced with the connection's address or the one the proxy reports.
    const proxied = clientIpHeader ? request.headers[clientIpHeader] : undefined
    headers.set('x-forwarded-for', typeof proxied === 'string' ? proxied : request.ip)
    let body: string | undefined
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.body !== undefined) {
      body = JSON.stringify(request.body)
      headers.set('content-type', 'application/json')
    }
    const webRequest = new Request(new URL(request.raw.url ?? '/', baseURL), {
      method: request.method,
      headers,
      body,
    })
    const response = await auth.handler(webRequest)
    response.headers.forEach((value, key) => reply.header(key, value))
    return reply.code(response.status).send(await response.text())
  })
  fastify.get('/api/me', async (request, reply) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) })
    if (!session) return reply.code(401).send({ error: 'Unauthorized' })
    return { user: session.user, session: session.session }
  })
  fastify.addHook('onRequest', async (request, reply) => {
    // Match on the resolved route: request.url is still percent-encoded, so /%61pi/... would
    // skip a prefix check and yet reach the /api/ handler.
    const route = request.routeOptions.url ?? ''
    if (route.startsWith('/api/auth/') || route === '/api/me' || route === '/api/health') return
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) })
    request.authUserId = session?.user.id
    if (route.startsWith('/api/') && !request.authUserId) {
      if (route.startsWith('/api/insights/'))
        return reply
          .header('Cache-Control', 'private, no-store')
          .code(HTTP_STATUS.UNAUTHORIZED)
          .send(
            InsightsFailure.parse({
              error: { code: 'UNAUTHORIZED', message: INSIGHTS_ERROR_MESSAGES.UNAUTHORIZED },
            }),
          )
      const error = new Error('Unauthorized')
      Object.assign(error, { statusCode: 401 })
      throw error
    }
  })
}
