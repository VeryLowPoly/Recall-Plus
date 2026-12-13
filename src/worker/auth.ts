import { createFreebuffAuth, isSameOriginRequest } from '@freebuff/auth'
import type { FreebuffAuth, FreebuffUser } from '@freebuff/auth'
import type { Context, MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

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

// A visitor needs no account to begin. This cookie names one browser's own
// guest account; the value is a random id, so nobody can guess another guest.
const GUEST_COOKIE = 'recall_guest'
const GUEST_ID = /^[0-9a-f-]{36}$/i
export const GUEST_PREFIX = 'guest:'

/**
 * The guest id saved on this device, or null on a first visit. The app keeps
 * the id in its own storage and sends it in a header, which does not expire.
 * The cookie is the fallback for requests that cannot send a header.
 */
export function guestId(c: Context<AppContext>): string | null {
  const sent = c.req.header('x-recall-guest')
  if (sent && GUEST_ID.test(sent)) return sent
  const value = getCookie(c, GUEST_COOKIE)
  return value && GUEST_ID.test(value) ? value : null
}

/** Remembers the guest id for a year, so progress survives a restart. */
export function issueGuest(c: Context<AppContext>, id: string): void {
  const origin = appOrigin(c.env, c.req.raw)
  setCookie(c, GUEST_COOKIE, id, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: origin ? new URL(origin).protocol === 'https:' : new URL(c.req.url).protocol === 'https:',
    maxAge: 60 * 60 * 24 * 365,
  })
}

export function clearGuest(c: Context<AppContext>): void {
  deleteCookie(c, GUEST_COOKIE, { path: '/' })
}

/** A Freebuff session cookie is present but could not be used. */
function hasAuthCookie(request: Request): boolean {
  return /(?:^|;\s*)(?:__Host-)?freebuff_session=/.test(request.headers.get('cookie') ?? '')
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

/**
 * Resolves the owner of a request and, for mutations, enforces same-origin.
 * A visitor who has not signed in is given a guest account instead of a form.
 */
export const requireUser: MiddlewareHandler<AppContext> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  const request = c.req.raw
  const origin = appOrigin(c.env, request)
  if (request.method !== 'GET' && request.method !== 'HEAD' && (!origin || !isSameOriginRequest(request, origin))) {
    return c.json({ error: 'Cross-origin request refused.' }, 403)
  }
  const user = await currentUser(c.env, request)
  if (user) {
    c.set('guest', false)
    c.set('user', user)
    return next()
  }
  // A session cookie that no longer works is an expired sign-in, not a new
  // visitor: do not mix account data with a fresh guest account.
  if (hasAuthCookie(request)) return c.json({ error: 'Sign in required.' }, 401)
  let id = guestId(c)
  if (!id) {
    id = crypto.randomUUID()
    issueGuest(c, id)
  } else if (getCookie(c, GUEST_COOKIE) !== id) {
    issueGuest(c, id)
  }
  c.set('guest', true)
  c.set('user', { sub: `${GUEST_PREFIX}${id}`, name: 'Guest' })
  await next()
}

export function privateJson<T>(c: Context<AppContext>, body: T, status = 200) {
  c.header('Cache-Control', 'private, no-store')
  return c.json(body as never, status as never)
}
