import { useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import type { JpVocabularyGroup } from '../../shared/jp-groups'
import type { JpStudyExample, JpStudyWord } from '../../shared/jp-study'
import { pickStudyWords } from '../../shared/jp-study'
import { Badge, Button, EmptyState, PageHeader, Skeleton, useToast } from '../components/ui'
import { createJpCard, jpCardInput, useJpVocab } from '../lib/jp/api'
import { loadVocabularyGroups } from '../lib/jp/groups'
import { indexVocab } from '../lib/jp/states'

function useGroups() {
  const [groups, setGroups] = useState<JpVocabularyGroup[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    loadVocabularyGroups()
      .then((loaded) => {
        if (live) setGroups(loaded)
      })
      .catch((problem: Error) => {
        if (live) setError(problem.message)
      })
    return () => {
      live = false
    }
  }, [])
  return { groups, error }
}

function GroupCard({ group, inCards }: { group: JpVocabularyGroup; inCards: number }) {
  return (
    <Link
      to={`/jp/vocab/${group.id}`}
      className="rounded-card bg-surface p-4 shadow-card transition-colors hover:bg-surface-2"
    >
      <p className="text-[15px] font-semibold">{group.title}</p>
      <p className="mt-0.5 text-[12.5px] text-muted">{group.words.length} words</p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-raised">
        <div
          className="h-full rounded-full bg-accent transition-[width]"
          style={{ width: `${Math.round((inCards / group.words.length) * 100)}%` }}
        />
      </div>
      <p className="mt-1.5 text-[11.5px] text-faint">
        {inCards} of {group.words.length} in your cards
      </p>
    </Link>
  )
}

export function Vocabulary() {
  const { groups, error } = useGroups()
  const { data: vocab } = useJpVocab()
  const index = indexVocab(vocab)

  return (
    <div>
      <PageHeader title="Vocabulary" subtitle="Themed groups of nouns, each with one example sentence to learn it in." />
      {error && <p className="mt-6 text-[13.5px] text-danger">{error}</p>}
      {!groups && !error && <Skeleton className="mt-6 h-40 rounded-card" />}
      {groups && (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {groups.map((group) => (
            <GroupCard
              key={group.id}
              group={group}
              inCards={group.words.filter((word) => index.cards.has(word.k) || index.known.has(word.k)).length}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function VocabularyGroup() {
  const { id } = useParams()
  const { groups, error } = useGroups()
  const { data: vocab } = useJpVocab()
  const index = indexVocab(vocab)
  const toast = useToast()
  const client = useQueryClient()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const group = groups?.find((item) => item.id === id)

  if (error) return <p className="text-[13.5px] text-danger">{error}</p>
  if (!groups) return <Skeleton className="h-40 rounded-card" />
  if (!group) {
    return (
      <EmptyState
        title="Group not found"
        description="Pick a group from the vocabulary list."
        action={<Link to="/jp/vocab" className="text-[13.5px] font-medium text-accent">Back to Vocabulary</Link>}
      />
    )
  }

  const picks = pickStudyWords({
    list: group.words,
    known: index.known,
    ignored: index.ignored,
    existing: new Set(index.cards.keys()),
    limit: group.words.length,
  })
  const pickByKey = new Map(picks.map((pick) => [pick.word.k, pick]))
  const known = group.words.filter((word) => index.known.has(word.k)).length
  const title = group.title

  async function add(selection: { word: JpStudyWord; example: JpStudyExample | null }[]) {
    if (busy || selection.length === 0) return false
    setBusy(true)
    try {
      for (const pick of selection) await createJpCard(jpCardInput(pick.word, pick.example, title))
      toast(selection.length === 1 ? `Added ${selection[0].word.k}` : `Added ${selection.length} cards`)
      void client.invalidateQueries({ queryKey: ['jp'] })
      return true
    } catch (problem) {
      toast((problem as Error).message, 'danger')
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <Link to="/jp/vocab" className="inline-flex items-center gap-1 text-[13.5px] font-medium text-muted transition-colors hover:text-fg">
        <ChevronLeft className="size-4" />
        Vocabulary
      </Link>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{group.title}</h1>
          <p className="mt-0.5 text-[13.5px] text-muted">
            {group.words.length} words · {known} known
          </p>
        </div>
        <Button
          variant="primary"
          disabled={busy || picks.length === 0}
          loading={busy}
          onClick={async () => {
            if (await add(picks)) navigate('/jp/review')
          }}
        >
          {picks.length === 0
            ? 'All words in your cards'
            : `Study ${picks.length} new ${picks.length === 1 ? 'word' : 'words'}`}
        </Button>
      </div>

      <div className="mt-6 flex flex-col gap-2">
        {group.words.map((word) => {
          const example = pickByKey.get(word.k)?.example ?? word.examples[0] ?? null
          const state = index.known.has(word.k) ? 'known' : index.cards.has(word.k) ? 'learning' : 'new'
          return (
            <div key={word.k} className="rounded-card bg-surface px-4 py-3 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[17px] font-semibold">{word.k}</span>
                    <span className="text-[12.5px] text-muted">{word.reading}</span>
                  </p>
                  <p className="mt-0.5 text-[13px] text-muted">{word.meaning}</p>
                </div>
                {state === 'known' ? (
                  <Badge tone="success">Known</Badge>
                ) : state === 'learning' ? (
                  <Badge tone="warning">In cards</Badge>
                ) : (
                  <Button size="sm" disabled={busy} onClick={() => void add([{ word, example }])} aria-label={`Add ${word.k}`}>
                    <Plus />
                    Add
                  </Button>
                )}
              </div>
              {example && <p className="mt-2 text-[15px] leading-[1.85]">{example.t}</p>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
