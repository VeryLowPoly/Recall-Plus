import { Hono, type Context } from 'hono'

import { privateJson } from '../auth'
import { id, now } from '../db'
import type { AppContext } from '../env'
import { DAY, schedule, type FsrsState, type Rating } from '../../shared/fsrs'
import type { JpCard, JpDay, JpOverview, JpSource, JpSourceKind, JpSourceSummary, JpVocab } from '../../shared/jp'

export const japanese = new Hono<AppContext>()

const KINDS = new Set<JpSourceKind>(['text', 'srt', 'vtt'])
const GRADUATED = 21

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max) : '')

function parseJsonArray(value: unknown): number[] | null {
  try {
    const parsed = JSON.parse(String(value ?? 'null'))
    if (Array.isArray(parsed)) return parsed.map(Number).filter((n) => Number.isFinite(n))
  } catch {
    /* ignore */
  }
  return null
}

function parseStringArray(value: unknown): string[] {
  try {
    const parsed = JSON.parse(String(value ?? 'null'))
    if (Array.isArray(parsed)) return parsed.map(String)
  } catch {
    /* ignore */
  }
  return []
}

function mapCard(row: Record<string, unknown>): JpCard {
  let pos: string[] = []
  try {
    const parsed = JSON.parse(String(row.pos ?? '[]'))
    if (Array.isArray(parsed)) pos = parsed.map(String)
  } catch {
    /* ignore */
  }
  return {
    id: row.id as string,
    lemma: row.lemma as string,
    reading: (row.reading as string) ?? '',
    meaning: (row.meaning as string) ?? '',
    pos,
    word: (row.word as string) ?? '',
    sentence: (row.sentence as string) ?? '',
    sourceTitle: (row.source_title as string | null) ?? null,
    sourceId: (row.source_id as string | null) ?? null,
    pitch: parseJsonArray(row.pitch),
    custom: Boolean(Number(row.custom ?? 0)),
    hasImage: Boolean(row.image_key),
    hasAudio: Boolean(row.audio_key),
    state: Number(row.state ?? 0) as FsrsState,
    due: Number(row.due),
    stability: Number(row.stability ?? 0),
    difficulty: Number(row.difficulty ?? 0),
    reps: Number(row.reps ?? 0),
    lapses: Number(row.lapses ?? 0),
    lastReview: row.last_review === null || row.last_review === undefined ? null : Number(row.last_review),
    createdAt: Number(row.created_at),
  }
}

function mapSource(row: Record<string, unknown>): JpSourceSummary {
  return {
    id: row.id as string,
    title: row.title as string,
    kind: (row.kind as JpSourceKind) ?? 'text',
    characters: Number(row.characters ?? 0),
    createdAt: Number(row.created_at),
  }
}

/** Start of the current UTC day. */
const dayStart = (t: number) => t - (t % DAY)

japanese.get('/overview', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const t = now()
  const [due, total, learning, known, today, retention, days] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS n FROM jp_cards WHERE owner_sub = ? AND due <= ?`).bind(owner, t),
    db.prepare(`SELECT COUNT(*) AS n FROM jp_cards WHERE owner_sub = ?`).bind(owner),
    db.prepare(`SELECT COUNT(*) AS n FROM jp_cards WHERE owner_sub = ? AND stability < ?`).bind(owner, GRADUATED),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM (
           SELECT lemma FROM jp_known WHERE owner_sub = ? AND state = 'known'
           UNION
           SELECT lemma FROM jp_cards WHERE owner_sub = ? AND stability >= ?
         )`,
      )
      .bind(owner, owner, GRADUATED),
    db.prepare(`SELECT COUNT(*) AS n FROM jp_reviews WHERE owner_sub = ? AND reviewed_at >= ?`).bind(owner, dayStart(t)),
    db
      .prepare(`SELECT COUNT(*) AS n, SUM(CASE WHEN rating > 1 THEN 1 ELSE 0 END) AS good FROM jp_reviews WHERE owner_sub = ? AND reviewed_at >= ?`)
      .bind(owner, t - 30 * DAY),
    db
      .prepare(
        `SELECT date(reviewed_at / 1000, 'unixepoch') AS day, COUNT(*) AS n, SUM(CASE WHEN rating > 1 THEN 1 ELSE 0 END) AS good
         FROM jp_reviews WHERE owner_sub = ? AND reviewed_at >= ? GROUP BY day`,
      )
      .bind(owner, dayStart(t) - 83 * DAY),
  ])

  const byDay = new Map((days.results as { day: string; n: number; good: number }[]).map((row) => [row.day, row]))
  const series: JpDay[] = []
  const cursor = new Date(dayStart(t))
  cursor.setUTCDate(cursor.getUTCDate() - 83)
  for (let i = 0; i < 84; i++) {
    const key = cursor.toISOString().slice(0, 10)
    const row = byDay.get(key)
    series.push({ date: key, reviews: Number(row?.n ?? 0), correct: Number(row?.good ?? 0) })
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }

  const totalReviews = Number((retention.results[0] as { n: number }).n)
  const goodReviews = Number((retention.results[0] as { good: number | null }).good ?? 0)
  const body: JpOverview = {
    due: Number((due.results[0] as { n: number }).n),
    cards: Number((total.results[0] as { n: number }).n),
    learning: Number((learning.results[0] as { n: number }).n),
    knownWords: Number((known.results[0] as { n: number }).n),
    reviewsToday: Number((today.results[0] as { n: number }).n),
    retention: totalReviews ? Math.round((goodReviews / totalReviews) * 100) : 0,
    days: series,
  }
  return privateJson(c, body)
})

japanese.get('/vocab', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const [known, ignored, cards] = await db.batch([
    db.prepare(`SELECT lemma FROM jp_known WHERE owner_sub = ? AND state = 'known'`).bind(owner),
    db.prepare(`SELECT lemma FROM jp_known WHERE owner_sub = ? AND state = 'ignored'`).bind(owner),
    db
      .prepare(`SELECT id, lemma, reading, meaning, state, stability, due FROM jp_cards WHERE owner_sub = ? ORDER BY created_at DESC LIMIT 5000`)
      .bind(owner),
  ])
  const body: JpVocab = {
    known: (known.results as { lemma: string }[]).map((row) => row.lemma),
    ignored: (ignored.results as { lemma: string }[]).map((row) => row.lemma),
    cards: (cards.results as Record<string, unknown>[]).map((row) => ({
      id: row.id as string,
      lemma: row.lemma as string,
      reading: (row.reading as string) ?? '',
      meaning: (row.meaning as string) ?? '',
      state: Number(row.state ?? 0) as FsrsState,
      stability: Number(row.stability ?? 0),
      due: Number(row.due),
    })),
  }
  return privateJson(c, body)
})

japanese.get('/custom', async (c) => {
  const rows = await c
    .get('db')
    .prepare(`SELECT * FROM jp_cards WHERE owner_sub = ? AND custom = 1 ORDER BY created_at DESC LIMIT 500`)
    .bind(c.get('user').sub)
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapCard) })
})

// Sources: pasted text or a subtitle file.

japanese.get('/sources', async (c) => {
  const rows = await c
    .get('db')
    .prepare(`SELECT id, title, kind, LENGTH(text) AS characters, created_at FROM jp_sources WHERE owner_sub = ? ORDER BY created_at DESC LIMIT 60`)
    .bind(c.get('user').sub)
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapSource) })
})

japanese.post('/sources', async (c) => {
  const input = await c.req.json<{ title?: string; text?: string; kind?: string }>()
  const title = text(input.title, 120) || 'Untitled text'
  const body = typeof input.text === 'string' ? input.text.slice(0, 400_000) : ''
  if (body.trim().length < 2) return c.json({ error: 'Paste some Japanese text or choose a subtitle file.' }, 400)
  const kind: JpSourceKind = KINDS.has(input.kind as JpSourceKind) ? (input.kind as JpSourceKind) : 'text'
  const sourceId = id()
  await c
    .get('db')
    .prepare(`INSERT INTO jp_sources (id, owner_sub, title, kind, text, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(sourceId, c.get('user').sub, title, kind, body, now())
    .run()
  return privateJson(c, { source: { id: sourceId, title, kind, characters: body.length, createdAt: now() } }, 201)
})

japanese.get('/sources/:id', async (c) => {
  const row = await c
    .get('db')
    .prepare(`SELECT id, title, kind, text, created_at FROM jp_sources WHERE owner_sub = ? AND id = ?`)
    .bind(c.get('user').sub, c.req.param('id'))
    .first<Record<string, unknown>>()
  if (!row) return c.json({ error: 'Not found.' }, 404)
  const body: JpSource = {
    id: row.id as string,
    title: row.title as string,
    kind: (row.kind as JpSourceKind) ?? 'text',
    characters: (row.text as string).length,
    createdAt: Number(row.created_at),
    text: row.text as string,
  }
  return privateJson(c, { source: body })
})

japanese.delete('/sources/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const sourceId = c.req.param('id')
  await db.batch([
    db.prepare(`UPDATE jp_cards SET source_id = NULL WHERE owner_sub = ? AND source_id = ?`).bind(owner, sourceId),
    db.prepare(`DELETE FROM jp_sources WHERE owner_sub = ? AND id = ?`).bind(owner, sourceId),
  ])
  return privateJson(c, { ok: true })
})

// Cards and reviews.

japanese.get('/due', async (c) => {
  const owner = c.get('user').sub
  const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') ?? 40) || 40))
  const [rows, count] = await c.get('db').batch([
    c
      .get('db')
      .prepare(`SELECT * FROM jp_cards WHERE owner_sub = ? AND due <= ? ORDER BY due ASC, created_at ASC LIMIT ?`)
      .bind(owner, now(), limit),
    c.get('db').prepare(`SELECT COUNT(*) AS n FROM jp_cards WHERE owner_sub = ? AND due <= ?`).bind(owner, now()),
  ])
  return privateJson(c, {
    items: (rows.results as Record<string, unknown>[]).map(mapCard),
    due: Number((count.results[0] as { n: number }).n),
  })
})

japanese.post('/cards', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const input = await c.req.json<{
    lemma?: string
    reading?: string
    meaning?: string
    pos?: string[]
    word?: string
    sentence?: string
    sourceTitle?: string
    sourceId?: string
    pitch?: number[]
    custom?: boolean
  }>()
  const lemma = text(input.lemma, 60)
  if (!lemma) return c.json({ error: 'A card needs a word.' }, 400)
  const meaning = text(input.meaning, 600)
  if (!meaning) return c.json({ error: 'A card needs a meaning.' }, 400)
  const reading = text(input.reading, 120)
  const pos = Array.isArray(input.pos) ? input.pos.slice(0, 5).map((tag) => text(tag, 30)).filter(Boolean) : []
  const word = text(input.word, 60) || lemma
  const sentence = text(input.sentence, 500)
  const sourceTitle = text(input.sourceTitle, 120) || null
  const sourceId = text(input.sourceId, 60) || null
  const pitch = Array.isArray(input.pitch) ? input.pitch.map(Number).filter((n) => Number.isFinite(n)).slice(0, 4) : []
  const custom = Boolean(input.custom)
  const t = now()

  const existing = await db.prepare(`SELECT * FROM jp_cards WHERE owner_sub = ? AND lemma = ?`).bind(owner, lemma).first<Record<string, unknown>>()
  if (existing) {
    // A card made in Create keeps any reading and pitch it already had when
    // the form did not send them. Once a card is custom, it stays custom.
    const nextCustom = custom || Boolean(Number(existing.custom ?? 0))
    const nextReading = nextCustom && !reading ? String(existing.reading ?? '') : reading
    const nextPos = nextCustom && pos.length === 0 ? parseStringArray(existing.pos) : pos
    const nextPitch = nextCustom && pitch.length === 0 ? (parseJsonArray(existing.pitch) ?? []) : pitch
    await db
      .prepare(`UPDATE jp_cards SET reading = ?, meaning = ?, pos = ?, word = ?, sentence = ?, source_title = ?, source_id = ?, pitch = ?, custom = ? WHERE owner_sub = ? AND id = ?`)
      .bind(nextReading, meaning, JSON.stringify(nextPos), word, sentence, sourceTitle, sourceId, JSON.stringify(nextPitch), nextCustom ? 1 : 0, owner, existing.id as string)
      .run()
    await db.prepare(`DELETE FROM jp_known WHERE owner_sub = ? AND lemma = ?`).bind(owner, lemma).run()
    const row = await db.prepare(`SELECT * FROM jp_cards WHERE owner_sub = ? AND id = ?`).bind(owner, existing.id as string).first<Record<string, unknown>>()
    return privateJson(c, { card: mapCard(row ?? existing), existed: true })
  }

  const cardId = id()
  await db.batch([
    db
      .prepare(
        `INSERT INTO jp_cards (id, owner_sub, lemma, reading, meaning, pos, word, sentence, source_title, source_id, pitch, custom, state, due, stability, difficulty, reps, lapses, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 0, 0, 0, ?)`,
      )
      .bind(cardId, owner, lemma, reading, meaning, JSON.stringify(pos), word, sentence, sourceTitle, sourceId, JSON.stringify(pitch), custom ? 1 : 0, t, t),
    db.prepare(`DELETE FROM jp_known WHERE owner_sub = ? AND lemma = ?`).bind(owner, lemma),
  ])
  const row = await db.prepare(`SELECT * FROM jp_cards WHERE owner_sub = ? AND id = ?`).bind(owner, cardId).first<Record<string, unknown>>()
  return privateJson(c, { card: mapCard(row as Record<string, unknown>), existed: false }, 201)
})

japanese.post('/cards/:id/reviews', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const cardId = c.req.param('id')
  const input = await c.req.json<{ rating?: number }>()
  const rating = Number(input.rating)
  if (![1, 2, 3, 4].includes(rating)) return c.json({ error: 'Give a grade from 1 to 4.' }, 400)
  const row = await db.prepare(`SELECT * FROM jp_cards WHERE owner_sub = ? AND id = ?`).bind(owner, cardId).first<Record<string, unknown>>()
  if (!row) return c.json({ error: 'Not found.' }, 404)
  const card = mapCard(row)
  const t = now()
  const next = schedule(
    {
      state: card.state,
      stability: card.stability,
      difficulty: card.difficulty,
      due: card.due,
      reps: card.reps,
      lapses: card.lapses,
      lastReview: card.lastReview,
    },
    rating as Rating,
    t,
  )
  const elapsed = card.lastReview === null ? 0 : Math.max(0, (t - card.lastReview) / DAY)
  await db.batch([
    db
      .prepare(`UPDATE jp_cards SET state = ?, due = ?, stability = ?, difficulty = ?, reps = ?, lapses = ?, last_review = ? WHERE owner_sub = ? AND id = ?`)
      .bind(next.state, next.due, next.stability, next.difficulty, next.reps, next.lapses, next.lastReview, owner, cardId),
    db
      .prepare(
        `INSERT INTO jp_reviews (id, owner_sub, card_id, rating, reviewed_at, elapsed_days, scheduled_days, state, stability, difficulty)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id(), owner, cardId, rating, t, elapsed, next.intervalDays, card.state, card.stability, card.difficulty),
  ])
  return privateJson(c, {
    card: { ...card, ...next },
    intervalDays: next.intervalDays,
  })
})

japanese.delete('/cards/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const cardId = c.req.param('id')
  const existing = await db
    .prepare(`SELECT image_key, audio_key FROM jp_cards WHERE owner_sub = ? AND id = ?`)
    .bind(owner, cardId)
    .first<{ image_key: string | null; audio_key: string | null }>()
  await db.prepare(`DELETE FROM jp_cards WHERE owner_sub = ? AND id = ?`).bind(owner, cardId).run()
  const keys = [existing?.image_key, existing?.audio_key].filter((key): key is string => Boolean(key))
  if (c.env.FILES && keys.length) await c.env.FILES.delete(keys)
  return privateJson(c, { ok: true })
})

// Card image and audio (R2). One file of each kind per card, replaced on upload.

const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'image/png',
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/webp': 'image/webp',
  'image/gif': 'image/gif',
}
const IMAGE_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }
const AUDIO_TYPES: Record<string, string> = {
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/mp4': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/ogg': 'audio/ogg',
  'audio/webm': 'audio/webm',
  'audio/aac': 'audio/aac',
  'audio/flac': 'audio/flac',
}
const AUDIO_EXT: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  webm: 'audio/webm',
  aac: 'audio/aac',
  flac: 'audio/flac',
}

const MEDIA = {
  image: {
    column: 'image_key',
    max: 4 * 1024 * 1024,
    error: 'Choose a PNG, JPEG, WebP or GIF image.',
    tooBig: 'Images are limited to 4 MB.',
  },
  audio: {
    column: 'audio_key',
    max: 10 * 1024 * 1024,
    error: 'Choose an MP3, M4A, WAV, OGG, WebM, AAC or FLAC audio file.',
    tooBig: 'Audio files are limited to 10 MB.',
  },
} as const

type MediaKind = keyof typeof MEDIA

function mediaType(file: File, kind: MediaKind): string | null {
  const raw = (file.type || '').toLowerCase().split(';')[0].trim()
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  return kind === 'image' ? (IMAGE_TYPES[raw] ?? IMAGE_EXT[ext] ?? null) : (AUDIO_TYPES[raw] ?? AUDIO_EXT[ext] ?? null)
}

async function putJpMedia(c: Context<AppContext>, kind: MediaKind) {
  const bucket = c.env.FILES
  if (!bucket) return c.json({ error: 'storage_missing', message: 'No file storage is attached yet. Add R2 storage named FILES and redeploy.' }, 503)
  const db = c.get('db')
  const owner = c.get('user').sub
  const cardId = c.req.param('id')
  const existing = await db
    .prepare(`SELECT image_key, audio_key FROM jp_cards WHERE owner_sub = ? AND id = ?`)
    .bind(owner, cardId)
    .first<{ image_key: string | null; audio_key: string | null }>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  const spec = MEDIA[kind]
  const form = await c.req.formData()
  const file = form.get('file')
  const contentType = file instanceof File ? mediaType(file, kind) : null
  if (!(file instanceof File) || !contentType) return c.json({ error: spec.error }, 400)
  if (file.size === 0) return c.json({ error: 'Choose a file that is not empty.' }, 400)
  if (file.size > spec.max) return c.json({ error: spec.tooBig }, 400)
  const previous = kind === 'image' ? existing.image_key : existing.audio_key
  const key = `${owner}/jp-cards/${cardId}/${kind}/${crypto.randomUUID()}`
  await bucket.put(key, file.stream(), { httpMetadata: { contentType } })
  await db.prepare(`UPDATE jp_cards SET ${spec.column} = ? WHERE owner_sub = ? AND id = ?`).bind(key, owner, cardId).run()
  if (previous) await bucket.delete(previous)
  return privateJson(c, { ok: true })
}

async function getJpMedia(c: Context<AppContext>, kind: MediaKind) {
  const bucket = c.env.FILES
  if (!bucket) return c.json({ error: 'Not found.' }, 404)
  const spec = MEDIA[kind]
  const row = await c
    .get('db')
    .prepare(`SELECT ${spec.column} AS media_key FROM jp_cards WHERE owner_sub = ? AND id = ?`)
    .bind(c.get('user').sub, c.req.param('id'))
    .first<{ media_key: string | null }>()
  if (!row?.media_key) return c.json({ error: 'Not found.' }, 404)
  const object = await bucket.get(row.media_key)
  if (!object) return c.json({ error: 'Not found.' }, 404)
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType ?? (kind === 'image' ? 'image/jpeg' : 'audio/mpeg'),
      'Content-Length': String(object.size),
      'Cache-Control': 'private, max-age=300',
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

japanese.put('/cards/:id/image', (c) => putJpMedia(c, 'image'))
japanese.put('/cards/:id/audio', (c) => putJpMedia(c, 'audio'))
japanese.get('/cards/:id/image', (c) => getJpMedia(c, 'image'))
japanese.get('/cards/:id/audio', (c) => getJpMedia(c, 'audio'))

japanese.post('/known', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const input = await c.req.json<{ lemma?: string; state?: string }>()
  const lemma = text(input.lemma, 60)
  if (!lemma) return c.json({ error: 'A word is needed.' }, 400)
  if (input.state !== 'known' && input.state !== 'ignored') {
    await db.prepare(`DELETE FROM jp_known WHERE owner_sub = ? AND lemma = ?`).bind(owner, lemma).run()
    return privateJson(c, { ok: true, state: null })
  }
  await db
    .prepare(
      `INSERT INTO jp_known (owner_sub, lemma, state, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(owner_sub, lemma) DO UPDATE SET state = excluded.state`,
    )
    .bind(owner, lemma, input.state, now())
    .run()
  return privateJson(c, { ok: true, state: input.state })
})

japanese.get('/export.csv', async (c) => {
  const rows = await c
    .get('db')
    .prepare(`SELECT * FROM jp_cards WHERE owner_sub = ? ORDER BY created_at ASC`)
    .bind(c.get('user').sub)
    .all<Record<string, unknown>>()
  const escaped = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`
  const lines = [
    ['Word', 'Reading', 'Meaning', 'Sentence', 'Source', 'Pitch accent', 'Part of speech', 'Reviews', 'Due'].map(escaped).join(','),
    ...rows.results.map((row) => {
      const card = mapCard(row)
      return [
        card.lemma,
        card.reading,
        card.meaning,
        card.sentence,
        card.sourceTitle ?? '',
        card.pitch?.join(',') ?? '',
        card.pos.join(', '),
        card.reps,
        new Date(card.due).toISOString(),
      ]
        .map(escaped)
        .join(',')
    }),
  ]
  c.header('Cache-Control', 'private, no-store')
  c.header('Content-Disposition', 'attachment; filename="japanese-cards.csv"')
  return c.body(`\uFEFF${lines.join('\r\n')}\r\n`, 200, { 'Content-Type': 'text/csv; charset=utf-8' })
})
