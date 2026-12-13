import { createFreebuffAuth, isSameOriginRequest } from '@freebuff/auth'
import type { FreebuffAuth, FreebuffUser } from '@freebuff/auth'
import type { Context, MiddlewareHandler } from 'hono'

import type { AppContext, Env } from './env'

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

// One development identity, honoured only on a loopback origin when no client
// ID or canonical origin is configured. It lets the template run before auth is provisioned and
// can never activate on a deployed site (its origin is never loopback).
export const DEV_USER: FreebuffUser = {
  sub: 'dev-user',
  name: 'Alex Morgan',
  email: 'alex@example.com',
  email_verified: true,
}

export function isLoopback(request: Request): boolean {
  return LOOPBACK.has(new URL(request.url).hostname)
}

// A cloud preview is not a loopback host, but the development user is still
// useful there. DEV_ORIGIN names that one page origin; it is off unless set in
// .dev.vars, so a deployed site never gets it. A proxy may rewrite the request
// host, so compare the browser's Origin or Referer header instead.
function isDevOrigin(env: Env, request: Request): boolean {
  if (!env.DEV_ORIGIN) return false
  const origin = request.headers.get('origin')
  if (origin) return origin === env.DEV_ORIGIN
  const referer = request.headers.get('referer')
  return Boolean(referer && (referer === env.DEV_ORIGIN || referer.startsWith(`${env.DEV_ORIGIN}/`)))
}

export function authMode(env: Env, request: Request): 'freebuff' | 'development' | 'off' {
  if (env.FREEBUFF_CLIENT_ID && env.APP_ORIGIN) return 'freebuff'
  if (env.FREEBUFF_CLIENT_ID || env.APP_ORIGIN) return 'off'
  return isLoopback(request) || isDevOrigin(env, request) ? 'development' : 'off'
}

let cached: { key: string; auth: FreebuffAuth } | undefined

/** One auth instance per isolate; recreated only if the config changes. */
export function getAuth(env: Env): FreebuffAuth | null {
  if (!env.FREEBUFF_CLIENT_ID || !env.APP_ORIGIN) return null
  const baseUrl = env.APP_ORIGIN
  const key = `${env.FREEBUFF_CLIENT_ID}|${env.FREEBUFF_ISSUER ?? ''}|${baseUrl}`
  if (cached?.key !== key) {
    cached = {
      key,
      auth: createFreebuffAuth({
        clientId: env.FREEBUFF_CLIENT_ID,
        issuer: env.FREEBUFF_ISSUER || undefined,
        baseUrl,
        allowInsecureLocalhost: new URL(baseUrl).protocol === 'http:' && LOOPBACK.has(new URL(baseUrl).hostname),
      }),
    }
  }
  return cached.auth
}

export async function currentUser(env: Env, request: Request): Promise<FreebuffUser | null> {
  const auth = getAuth(env)
  if (auth) return auth.getUser(request)
  return authMode(env, request) === 'development' ? DEV_USER : null
}

export function appOrigin(env: Env, request: Request): string | null {
  if (env.APP_ORIGIN) return env.APP_ORIGIN
  if (authMode(env, request) !== 'development') return null
  // Behind a local proxy the request host is not the page origin, so trust the
  // configured development origin instead of the rewritten request URL.
  return env.DEV_ORIGIN ?? new URL(request.url).origin
}

/** Requires a signed-in user and, for mutations, a same-origin request. */
export const requireUser: MiddlewareHandler<AppContext> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  const request = c.req.raw
  const origin = appOrigin(c.env, request)
  if (request.method !== 'GET' && request.method !== 'HEAD' && (!origin || !isSameOriginRequest(request, origin))) {
    return c.json({ error: 'Cross-origin request refused.' }, 403)
  }
  const user = await currentUser(c.env, request)
  if (!user) return c.json({ error: 'Sign in required.' }, 401)
  c.set('user', user)
  await next()
}

export function privateJson<T>(c: Context<AppContext>, body: T, status = 200) {
  c.header('Cache-Control', 'private, no-store')
  return c.json(body as never, status as never)
}
