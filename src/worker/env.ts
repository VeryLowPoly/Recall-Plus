import type { FreebuffUser } from '@freebuff/auth'

export interface Env {
  ASSETS: Fetcher
  // Attached by Freebuff Sites once provisioned (sites_add_storage). Optional so
  // the app can explain what is missing instead of crashing.
  DB?: D1Database
  FILES?: R2Bucket
  // Injected on deploy once Sign in with Freebuff is enabled (sites_enable_auth).
  FREEBUFF_CLIENT_ID?: string
  FREEBUFF_ISSUER?: string
  APP_ORIGIN?: string
  // Local development only: one extra origin (for example a cloud preview)
  // that may use the development user. Set it in .dev.vars, never on a site.
  DEV_ORIGIN?: string
}

export type Variables = {
  user: FreebuffUser
  db: D1Database
  // True when the request is served for an account-free guest.
  guest: boolean
}

export type AppContext = { Bindings: Env; Variables: Variables }
