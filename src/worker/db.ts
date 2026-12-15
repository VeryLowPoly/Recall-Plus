import type { MiddlewareHandler } from 'hono'

import { clearGuest, GUEST_PREFIX, guestId } from './auth'
import type { AppContext } from './env'

// Schema lives with the Worker: D1 has no migration tool on Freebuff Sites, so
// tables are created on the first request of each isolate. Add new statements
// at the end; never edit existing ones in place once deployed.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    owner_sub TEXT PRIMARY KEY,
    seeded_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS decks (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    hue INTEGER NOT NULL DEFAULT 250,
    last_studied_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS decks_owner ON decks(owner_sub, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    deck_id TEXT NOT NULL,
    term TEXT NOT NULL,
    definition TEXT NOT NULL,
    image_key TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS cards_deck ON cards(owner_sub, deck_id, position)`,
  `CREATE TABLE IF NOT EXISTS card_progress (
    card_id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    deck_id TEXT NOT NULL,
    correct INTEGER NOT NULL DEFAULT 0,
    incorrect INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0,
    mastery INTEGER NOT NULL DEFAULT 0,
    next_due INTEGER,
    last_seen INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS progress_deck ON card_progress(owner_sub, deck_id)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    deck_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    score INTEGER NOT NULL,
    total INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(owner_sub, created_at DESC)`,
  // Japanese immersion: saved texts, known words, sentence cards and a review
  // log. These are separate from decks and cards, so the original app is
  // untouched.
  `CREATE TABLE IF NOT EXISTS jp_sources (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    title TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'text',
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS jp_sources_owner ON jp_sources(owner_sub, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS jp_known (
    owner_sub TEXT NOT NULL,
    lemma TEXT NOT NULL,
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (owner_sub, lemma)
  )`,
  `CREATE TABLE IF NOT EXISTS jp_cards (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    lemma TEXT NOT NULL,
    reading TEXT NOT NULL DEFAULT '',
    meaning TEXT NOT NULL DEFAULT '',
    pos TEXT NOT NULL DEFAULT '[]',
    word TEXT NOT NULL DEFAULT '',
    sentence TEXT NOT NULL DEFAULT '',
    source_title TEXT,
    source_id TEXT,
    pitch TEXT,
    state INTEGER NOT NULL DEFAULT 0,
    due INTEGER NOT NULL,
    stability REAL NOT NULL DEFAULT 0,
    difficulty REAL NOT NULL DEFAULT 0,
    reps INTEGER NOT NULL DEFAULT 0,
    lapses INTEGER NOT NULL DEFAULT 0,
    last_review INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS jp_cards_lemma ON jp_cards(owner_sub, lemma)`,
  `CREATE INDEX IF NOT EXISTS jp_cards_due ON jp_cards(owner_sub, due)`,
  `CREATE TABLE IF NOT EXISTS jp_reviews (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    card_id TEXT NOT NULL,
    rating INTEGER NOT NULL,
    reviewed_at INTEGER NOT NULL,
    elapsed_days REAL NOT NULL DEFAULT 0,
    scheduled_days REAL NOT NULL DEFAULT 0,
    state INTEGER NOT NULL DEFAULT 0,
    stability REAL,
    difficulty REAL
  )`,
  `CREATE INDEX IF NOT EXISTS jp_reviews_owner ON jp_reviews(owner_sub, reviewed_at DESC)`,
]

// New columns for tables that already exist on deployed sites. Each one is
// added only when PRAGMA table_info says it is missing.
const MIGRATIONS = [
  { table: 'jp_cards', column: 'custom', sql: `ALTER TABLE jp_cards ADD COLUMN custom INTEGER NOT NULL DEFAULT 0` },
  { table: 'jp_cards', column: 'image_key', sql: `ALTER TABLE jp_cards ADD COLUMN image_key TEXT` },
  { table: 'jp_cards', column: 'audio_key', sql: `ALTER TABLE jp_cards ADD COLUMN audio_key TEXT` },
]

const ready = new WeakMap<D1Database, Promise<void>>()

export function ensureSchema(db: D1Database): Promise<void> {
  let pending = ready.get(db)
  if (!pending) {
    pending = db
      .batch(SCHEMA.map((sql) => db.prepare(sql)))
      .then(async () => {
        for (const migration of MIGRATIONS) {
          const info = await db.prepare(`PRAGMA table_info(${migration.table})`).all<{ name: string }>()
          if (!info.results.some((column) => column.name === migration.column)) {
            try {
              await db.prepare(migration.sql).run()
            } catch (error) {
              // Another isolate may have added the same column first.
              if (!(error instanceof Error) || !/duplicate column name/i.test(error.message)) throw error
            }
          }
        }
      })
      .catch((error) => {
        ready.delete(db)
        throw error
      })
    ready.set(db, pending)
  }
  return pending
}

export const requireDb: MiddlewareHandler<AppContext> = async (c, next) => {
  const db = c.env.DB
  if (!db) {
    return c.json({ error: 'database_missing', message: 'No database is attached yet. Add D1 storage named DB and redeploy.' }, 503)
  }
  await ensureSchema(db)
  c.set('db', db)
  // A guest who then signs in keeps the work they did first. A browser with an
  // account may still send an old device id: only take it if it holds data.
  const guest = c.get('guest') ? null : guestId(c)
  if (guest) {
    const owner = `${GUEST_PREFIX}${guest}`
    const saved = await db.prepare(`SELECT 1 AS n FROM users WHERE owner_sub = ?`).bind(owner).first()
    if (saved) {
      await adoptGuest(db, owner, c.get('user').sub)
      clearGuest(c)
    }
  }
  await next()
}

/**
 * Moves a guest's rows to the account that just signed in, then drops the
 * guest. A saved word that the account already has stays with the account's
 * own copy (and its review history), and the guest's review log still counts.
 */
export async function adoptGuest(db: D1Database, guest: string, owner: string): Promise<void> {
  const moved = ['decks', 'cards', 'card_progress', 'sessions', 'jp_sources', 'jp_reviews']
  await db.batch([
    // Keep the guest's seeded marker so /me does not add sample decks twice.
    db
      .prepare(
        `INSERT INTO users (owner_sub, seeded_at, created_at) SELECT ?, seeded_at, created_at FROM users WHERE owner_sub = ?
         ON CONFLICT(owner_sub) DO UPDATE SET seeded_at = COALESCE(users.seeded_at, excluded.seeded_at)`,
      )
      .bind(owner, guest),
    ...moved.map((table) => db.prepare(`UPDATE ${table} SET owner_sub = ? WHERE owner_sub = ?`).bind(owner, guest)),
    db.prepare(`UPDATE OR IGNORE jp_known SET owner_sub = ? WHERE owner_sub = ?`).bind(owner, guest),
    db.prepare(`DELETE FROM jp_known WHERE owner_sub = ?`).bind(guest),
    db.prepare(`UPDATE OR IGNORE jp_cards SET owner_sub = ? WHERE owner_sub = ?`).bind(owner, guest),
    db.prepare(`DELETE FROM jp_cards WHERE owner_sub = ?`).bind(guest),
    db.prepare(`DELETE FROM users WHERE owner_sub = ?`).bind(guest),
  ])
}

export const id = () => crypto.randomUUID()
export const now = () => Date.now()

export function hueFor(text: string): number {
  let h = 0
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

type Row = Record<string, unknown>

export const DECK_SELECT = `
  SELECT d.*,
    (SELECT COUNT(*) FROM cards c WHERE c.deck_id = d.id AND c.owner_sub = d.owner_sub) AS card_count,
    (SELECT COUNT(*) FROM card_progress p WHERE p.deck_id = d.id AND p.owner_sub = d.owner_sub AND p.mastery >= 80) AS mastered,
    (SELECT COALESCE(AVG(COALESCE(p.mastery, 0)), 0) FROM cards c LEFT JOIN card_progress p ON p.card_id = c.id WHERE c.deck_id = d.id AND c.owner_sub = d.owner_sub) AS mastery,
    (SELECT COUNT(*) FROM cards c LEFT JOIN card_progress p ON p.card_id = c.id WHERE c.deck_id = d.id AND c.owner_sub = d.owner_sub AND (p.next_due IS NULL OR p.next_due <= ?)) AS due_count
  FROM decks d`

export function mapDeck(r: Row) {
  return {
    id: r.id as string,
    title: r.title as string,
    description: (r.description as string | null) ?? null,
    hue: Number(r.hue ?? 250),
    cardCount: Number(r.card_count ?? 0),
    mastered: Number(r.mastered ?? 0),
    mastery: Math.round(Number(r.mastery ?? 0)),
    dueCount: Number(r.due_count ?? 0),
    lastStudiedAt: r.last_studied_at === null || r.last_studied_at === undefined ? null : Number(r.last_studied_at),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}

export const CARD_SELECT = `
  SELECT c.*, p.correct, p.incorrect, p.streak, p.mastery, p.next_due, p.last_seen
  FROM cards c LEFT JOIN card_progress p ON p.card_id = c.id`

export function mapCard(r: Row) {
  return {
    id: r.id as string,
    deckId: r.deck_id as string,
    term: r.term as string,
    definition: r.definition as string,
    hasImage: Boolean(r.image_key),
    position: Number(r.position ?? 0),
    progress: {
      correct: Number(r.correct ?? 0),
      incorrect: Number(r.incorrect ?? 0),
      streak: Number(r.streak ?? 0),
      mastery: Number(r.mastery ?? 0),
      nextDue: r.next_due === null || r.next_due === undefined ? null : Number(r.next_due),
      lastSeen: r.last_seen === null || r.last_seen === undefined ? null : Number(r.last_seen),
    },
  }
}

export function mapSession(r: Row) {
  const total = Number(r.total)
  const score = Number(r.score)
  return {
    id: r.id as string,
    deckId: r.deck_id as string,
    deckTitle: (r.deck_title as string | undefined) ?? undefined,
    mode: r.mode as 'flashcards' | 'learn' | 'match',
    score,
    total,
    accuracy: total ? Math.round((score / total) * 100) : 0,
    durationMs: Number(r.duration_ms ?? 0),
    createdAt: Number(r.created_at),
  }
}

/** Consecutive days with at least one session, ending today or yesterday. */
export function streakFrom(days: Set<string>): { current: number; longest: number } {
  const key = (d: Date) => d.toISOString().slice(0, 10)
  const cursor = new Date()
  cursor.setUTCHours(0, 0, 0, 0)
  if (!days.has(key(cursor))) cursor.setUTCDate(cursor.getUTCDate() - 1)
  let current = 0
  while (days.has(key(cursor))) {
    current++
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  }
  const sorted = [...days].sort()
  let longest = 0
  let run = 0
  let previous: string | null = null
  for (const day of sorted) {
    if (previous) {
      const prev = new Date(previous)
      prev.setUTCDate(prev.getUTCDate() + 1)
      run = key(prev) === day ? run + 1 : 1
    } else run = 1
    longest = Math.max(longest, run)
    previous = day
  }
  return { current, longest: Math.max(longest, current) }
}
