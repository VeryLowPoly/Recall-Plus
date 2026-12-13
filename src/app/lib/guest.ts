// The guest account id is kept on this device, so a visitor can study without
// ever signing up. Every API call sends it in a header; the server also sets a
// cookie for requests that cannot send headers, such as an image link.
const KEY = 'recall.guest'
const ID = /^[0-9a-f-]{36}$/i

export const GUEST_HEADER = 'x-recall-guest'

let cached: string | null = null
// A visitor who has an account never sends a guest id.
let active = true

/** The id saved on this device, made on the first visit. */
export function guestKey(): string | null {
  if (!active) return null
  if (cached) return cached
  try {
    const saved = localStorage.getItem(KEY)
    if (saved && ID.test(saved)) return (cached = saved)
    const made = crypto.randomUUID()
    localStorage.setItem(KEY, made)
    return (cached = made)
  } catch {
    // Storage is blocked (some private modes). The server cookie still works.
    return null
  }
}

/** Once the visitor has an account, the device no longer needs a guest id. */
export function forgetGuest(): void {
  cached = null
  active = false
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* nothing to remove */
  }
}
