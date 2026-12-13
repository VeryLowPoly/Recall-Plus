import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import {
  appOrigin,
  authMode,
  currentUser,
  getAuth,
  requireUser,
} from '../src/worker/auth'
import type { AppContext, Env } from '../src/worker/env'

const request = new Request('http://localhost:5173/')

test('only an entirely unconfigured loopback preview gets a development user', async () => {
  expect(authMode({}, request)).toBe('development')
  expect(await currentUser({}, request)).toMatchObject({ sub: 'dev-user' })
  expect(authMode({}, new Request('https://app.example.test/'))).toBe('off')
  for (const env of [
    { APP_ORIGIN: 'https://app.example.test' },
    { FREEBUFF_CLIENT_ID: 'test-client' },
  ]) {
    expect(authMode(env, request)).toBe('off')
    expect(await currentUser(env, request)).toBeNull()
    expect(getAuth(env)).toBeNull()
  }
})

test('a configured development origin may use the development user behind a proxy', () => {
  const env = { DEV_ORIGIN: 'https://preview.example' }
  const proxied = new Request('http://10.0.0.5:3000/api/me', { headers: { referer: 'https://preview.example/' } })
  expect(authMode(env, proxied)).toBe('development')
  const post = new Request('http://10.0.0.5:3000/api/me', { method: 'POST', headers: { origin: 'https://preview.example' } })
  expect(appOrigin(env, post)).toBe('https://preview.example')
  expect(authMode(env, new Request('https://other.example/'))).toBe('off')
})

test('configured auth uses the canonical origin and reuses its SDK instance', () => {
  const env = {
    FREEBUFF_CLIENT_ID: 'test-client',
    APP_ORIGIN: 'https://app.example.test',
  }
  expect(appOrigin(env, new Request('https://other.example/'))).toBe(
    'https://app.example.test',
  )
  expect(getAuth(env)).toBe(getAuth(env))
  expect(appOrigin({}, new Request('https://other.example/'))).toBeNull()
})

test('a visitor with no account gets a guest identity that their browser keeps', async () => {
  const app = new Hono<AppContext>()
  app.use('*', requireUser)
  app.all('*', (c) => c.json({ user: c.get('user').sub, guest: c.get('guest') }))
  const env = { FREEBUFF_CLIENT_ID: 'test-client', APP_ORIGIN: 'https://app.example.test' } as Env
  const first = await app.request('https://app.example.test/private', {}, env)
  expect(first.status).toBe(200)
  expect(first.headers.get('Cache-Control')).toBe('private, no-store')
  const value = /recall_guest=([0-9a-f-]{36})/.exec(first.headers.get('set-cookie') ?? '')?.[1]
  expect(value).toBeTruthy()
  expect(first.headers.get('set-cookie')).toContain('HttpOnly')
  expect(await first.json()).toEqual({ user: `guest:${value}`, guest: true })

  const again = await app.request('https://app.example.test/private', { headers: { Cookie: `recall_guest=${value}` } }, env)
  expect(await again.json()).toEqual({ user: `guest:${value}`, guest: true })
  expect(again.headers.get('set-cookie')).toBeNull()

  // A made-up cookie value does not pick an identity. The browser gets a new one.
  const forged = await app.request('https://app.example.test/private', { headers: { Cookie: 'recall_guest=someone-else' } }, env)
  expect(forged.headers.get('set-cookie')).toContain('recall_guest=')
  expect((await forged.json()).user).not.toBe('guest:someone-else')
})

test('the id saved on the device keeps the guest after the cookie is gone', async () => {
  const app = new Hono<AppContext>()
  app.use('*', requireUser)
  app.all('*', (c) => c.json({ user: c.get('user').sub, guest: c.get('guest') }))
  const env = { FREEBUFF_CLIENT_ID: 'test-client', APP_ORIGIN: 'https://app.example.test' } as Env
  const saved = '11111111-2222-3333-4444-555555555555'
  const response = await app.request('https://app.example.test/private', { headers: { 'x-recall-guest': saved } }, env)
  expect(await response.json()).toEqual({ user: `guest:${saved}`, guest: true })
  // The cookie is set again from the saved id, as a fallback.
  expect(response.headers.get('set-cookie')).toContain(`recall_guest=${saved}`)
  // A stale cookie never wins over the id the device sends.
  const both = await app.request(
    'https://app.example.test/private',
    { headers: { 'x-recall-guest': saved, Cookie: 'recall_guest=99999999-8888-7777-6666-555555555555' } },
    env,
  )
  expect((await both.json()).user).toBe(`guest:${saved}`)
})

test('a broken sign-in asks to sign in again instead of starting a guest', async () => {
  const app = new Hono<AppContext>()
  app.use('*', requireUser)
  app.all('*', (c) => c.json({ user: c.get('user').sub }))
  const env = { FREEBUFF_CLIENT_ID: 'test-client', APP_ORIGIN: 'https://app.example.test' } as Env
  const response = await app.request('https://app.example.test/private', { headers: { Cookie: 'freebuff_session=stale' } }, env)
  expect(response.status).toBe(401)
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
})

test('writes from another origin are refused', async () => {
  const app = new Hono<AppContext>()
  app.use('*', requireUser)
  app.all('*', (c) => c.json({ user: c.get('user').sub }))
  for (const origin of ['https://foreign.example', '']) {
    const response = await app.request('http://localhost:5173/private', { method: 'POST', headers: { Origin: origin } }, {} as Env)
    expect(response.status).toBe(403)
  }
  const own = await app.request('http://localhost:5173/private', { method: 'POST', headers: { Origin: 'http://localhost:5173' } }, {} as Env)
  expect(own.status).toBe(200)
})
