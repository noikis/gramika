import type { FastifyReply, FastifyRequest } from 'fastify'
import '../fastify-types'

const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS

export type RateLimitRule = { max: number; windowMs: number }

export const AI_RATE_LIMITS: readonly RateLimitRule[] = [
  { max: 10, windowMs: MINUTE_MS },
  { max: 200, windowMs: DAY_MS },
]

/**
 * Fixed-window counter. Returns 0 when the call is allowed, otherwise the seconds to wait.
 * Counts live in memory, so a restart resets them; that is enough for a single server.
 */
export function createRateLimiter(rules: readonly RateLimitRule[], clock: () => number = Date.now) {
  const counts = new Map<string, { count: number; resetAt: number }[]>()

  return function take(key: string): number {
    const now = clock()
    const windows = rules.map((rule, index) => {
      const window = counts.get(key)?.[index]
      return window && window.resetAt > now ? window : { count: 0, resetAt: now + rule.windowMs }
    })
    const blockedUntil = Math.max(
      0,
      ...windows
        .filter((window, index) => window.count >= rules[index]!.max)
        .map((window) => window.resetAt),
    )
    if (blockedUntil) return Math.ceil((blockedUntil - now) / 1000)

    for (const window of windows) window.count++
    counts.set(key, windows)
    return 0
  }
}

/** Route hook. Each route passes `reject` so the 429 matches its own error contract. */
export function rateLimitHook(
  take: ReturnType<typeof createRateLimiter>,
  reject: (reply: FastifyReply) => FastifyReply,
) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    // Without configured authentication there are no users, so everyone shares one allowance.
    const retryAfter = take(request.authUserId ?? 'anonymous')
    if (retryAfter) return reject(reply.header('Retry-After', retryAfter))
  }
}
