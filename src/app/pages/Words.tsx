import { Download, Search, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'

import { Badge, Button, Card, EmptyState, Input, Skeleton, useToast } from '../components/ui'
import { useApiMutation } from '../lib/api'
import { cx } from '../lib/cx'
import { deleteJpCard, JP_EXPORT_URL, setJpKnown, useJpVocab } from '../lib/jp/api'
import { loadKanji, type KanjiInfo } from '../lib/jp/dictionary'
import { GRADUATED_STABILITY } from '../lib/jp/states'

const KANJI = /[\u3400-\u4dbf\u4e00-\u9fff々]/

function dueLabel(due: number): string {
  const days = Math.round((due - Date.now()) / 86_400_000)
  if (days <= 0) return 'due now'
  if (days === 1) return 'tomorrow'
  if (days < 30) return `in ${days} days`
  return `in ${Math.round(days / 30)} months`
}

export function Words() {
  const toast = useToast()
  const { data, isLoading } = useJpVocab()
  const [tab, setTab] = useState<'cards' | 'known'>('cards')
  const [query, setQuery] = useState('')
  const [kanji, setKanji] = useState<KanjiInfo[]>([])

  const remove = useApiMutation(deleteJpCard, ['jp'], { onSuccess: () => toast('Card deleted') })
  const forget = useApiMutation((lemma: string) => setJpKnown(lemma, 'none'), ['jp'], { onSuccess: () => toast('Mark removed') })

  useEffect(() => {
    loadKanji()
      .then(setKanji)
      .catch(() => undefined)
  }, [])

  const cards = data?.cards ?? []
  const known = data?.known ?? []
  const search = query.trim().toLowerCase()
  const filteredCards = useMemo(
    () =>
      cards.filter(
        (card) => !search || card.lemma.includes(search) || card.reading.includes(search) || card.meaning.toLowerCase().includes(search),
      ),
    [cards, search],
  )
  const filteredKnown = useMemo(() => known.filter((lemma) => !search || lemma.includes(search)), [known, search])

  const used = useMemo(() => {
    const set = new Set<string>()
    for (const card of cards) for (const char of card.lemma) if (KANJI.test(char)) set.add(char)
    return set
  }, [cards])
  const kanjiInCards = useMemo(() => kanji.filter((entry) => used.has(entry.c)).slice(0, 120), [kanji, used])

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.02em]">Words</h1>
          <p className="mt-1 text-[14.5px] text-muted">
            {cards.length} cards · {known.length} words marked known
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={JP_EXPORT_URL}
            className="inline-flex h-9 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3.5 text-[13.5px] font-medium shadow-card hover:bg-surface-2"
          >
            <Download className="size-4" />
            Export CSV
          </a>
          <Link to="/read" className="inline-flex h-9 items-center rounded-control bg-accent px-3.5 text-[13.5px] font-medium text-white hover:bg-accent-deep">
            Immerse
          </Link>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <div className="grid h-9 grid-cols-2 rounded-control bg-surface-2 p-1 text-[13px] font-medium">
          {(['cards', 'known'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cx('min-w-[92px] rounded-[10px] px-3 transition-colors', tab === key ? 'bg-surface shadow-card' : 'text-muted')}
            >
              {key === 'cards' ? `Cards (${cards.length})` : `Known (${known.length})`}
            </button>
          ))}
        </div>
        <label className="relative flex-1 sm:max-w-[280px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search words and meanings" className="pl-9" />
        </label>
      </div>

      {isLoading && <Skeleton className="mt-4 h-40 rounded-card" />}

      {tab === 'cards' && !isLoading && (
        <div className="mt-4 flex flex-col gap-2">
          {filteredCards.map((card) => (
            <div key={card.id} className="group flex items-center gap-4 rounded-card bg-surface px-4 py-3 shadow-card">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[16px] font-semibold">{card.lemma}</span>
                  <span className="text-[12.5px] text-muted">{card.reading}</span>
                </p>
                <p className="truncate text-[13px] text-muted">{card.meaning}</p>
              </div>
              <div className="flex items-center gap-3">
                <Badge tone={card.stability >= GRADUATED_STABILITY ? 'success' : 'warning'}>
                  {card.stability >= GRADUATED_STABILITY ? 'Known' : 'Learning'}
                </Badge>
                <span className="hidden w-[86px] text-right text-[12.5px] text-faint sm:block">{dueLabel(card.due)}</span>
                <button
                  type="button"
                  aria-label={`Delete ${card.lemma}`}
                  onClick={() => remove.mutate(card.id)}
                  className="grid size-8 place-items-center rounded-tile text-faint opacity-0 transition-opacity hover:bg-surface-2 hover:text-danger group-hover:opacity-100"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          ))}
          {filteredCards.length === 0 && (
            <EmptyState
              icon={<Search />}
              title={search ? 'No cards match' : 'No cards yet'}
              description={search ? 'Try a different word.' : 'Open a text and click a word, or make a card in Create.'}
            />
          )}
        </div>
      )}

      {tab === 'known' && !isLoading && (
        <div className="mt-4 flex flex-col gap-2">
          {filteredKnown.map((lemma) => (
            <div key={lemma} className="flex items-center gap-4 rounded-card bg-surface px-4 py-3 shadow-card">
              <p className="flex-1 text-[16px] font-medium">{lemma}</p>
              <Button size="sm" onClick={() => forget.mutate(lemma)}>
                Not known
              </Button>
            </div>
          ))}
          {filteredKnown.length === 0 && (
            <EmptyState icon={<Search />} title="No known words yet" description="Click a word while reading and choose Mark known." />
          )}
        </div>
      )}

      {kanjiInCards.length > 0 && (
        <Card className="mt-8 p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[14px] font-semibold">Kanji in your cards</h2>
            <span className="text-[12.5px] text-faint">常用 order · {kanjiInCards.length} of 2,136</span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {kanjiInCards.map((entry) => (
              <div key={entry.c} className="flex items-center gap-3 rounded-tile border border-line px-3 py-2">
                <span className="text-[24px] leading-none">{entry.c}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[12.5px] text-fg">{entry.m.join(', ')}</span>
                  <span className="block text-[11px] text-faint">
                    {entry.g === 8 ? 'jōyō' : `grade ${entry.g}`} · {entry.s} strokes
                  </span>
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}
