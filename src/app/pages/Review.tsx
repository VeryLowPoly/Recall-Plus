import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { PitchAccent } from '../components/PitchAccent'
import { StudyFrame } from '../components/Shell'
import { Button, Spinner, useToast } from '../components/ui'
import { RATINGS, RATING_LABELS, formatInterval, schedule, type Rating } from '../../shared/fsrs'
import type { JpCard } from '../../shared/jp'
import { pickStudyWords } from '../../shared/jp-study'
import { createJpCard, fetchJpVocab, reviewJpCard, useJpDue } from '../lib/jp/api'
import { indexVocab, posLabels } from '../lib/jp/states'
import { loadStudyWords } from '../lib/jp/study'
import { useSentenceTranslation } from '../lib/jp/translations'

/** How many new words one tap of "Study more" adds. */
const NEW_WORDS = 5

const GRADE_CLASS: Record<Rating, string> = {
  1: 'border-danger/30 bg-danger-soft text-danger hover:bg-danger hover:text-white',
  2: 'border-warning/30 bg-warning-soft text-warning hover:bg-warning hover:text-white',
  3: 'border-success/30 bg-success-soft text-success hover:bg-success hover:text-white',
  4: 'border-info/30 bg-info-soft text-info hover:bg-info hover:text-white',
}

function Highlighted({ sentence, target }: { sentence: string; target: string }) {
  const at = target ? sentence.indexOf(target) : -1
  if (at < 0) return <>{sentence}</>
  return (
    <>
      {sentence.slice(0, at)}
      <span className="rounded-[6px] bg-accent-soft px-1 font-semibold text-accent-deep">{target}</span>
      {sentence.slice(at + target.length)}
    </>
  )
}

export function Review() {
  const navigate = useNavigate()
  const toast = useToast()
  const client = useQueryClient()
  const { data, dataUpdatedAt, isLoading } = useJpDue()
  const [cards, setCards] = useState<JpCard[] | null>(null)
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [log, setLog] = useState<Rating[]>([])
  const [saving, setSaving] = useState(false)
  // Fetches older than this are ignored, so a new session starts on fresh data.
  const [since, setSince] = useState(0)
  // True while a "Study more" tap waits for a fresh list of due cards.
  const checking = useRef(false)
  const adding = useRef(false)

  // The cached list can be out of date (a card saved after the last visit is
  // missing from it). Take the server list until the learner shows an answer
  // or grades a card; after that, keep the session list so progress is safe.
  const started = revealed || log.length > 0
  useEffect(() => {
    if (!data || started || dataUpdatedAt < since) return
    setCards(data.items)
    setIndex(0)
    if (checking.current) {
      checking.current = false
      if (data.items.length === 0) void addNewWords()
    }
  }, [data, dataUpdatedAt, started, since, toast])

  const card = cards?.[index]
  const done = Boolean(cards) && index >= (cards?.length ?? 0)
  const translation = useSentenceTranslation(card?.custom ? undefined : card?.sentence)

  /** Adds the next common words, each in a sentence that uses known words. */
  async function addNewWords() {
    if (adding.current) return
    adding.current = true
    try {
      setCards(null)
      const [vocab, list] = await Promise.all([fetchJpVocab(), loadStudyWords()])
      const index = indexVocab(vocab)
      const picks = pickStudyWords({
        list,
        known: index.known,
        ignored: index.ignored,
        existing: new Set(index.cards.keys()),
        limit: NEW_WORDS,
      })
      if (picks.length === 0) {
        setCards([])
        toast('You have every word in the common list. Keep reading.')
        return
      }
      for (const { word, example } of picks) {
        await createJpCard({
          lemma: word.k,
          reading: word.reading,
          meaning: word.meaning,
          pos: word.pos,
          word: example?.w ?? word.k,
          sentence: example?.t ?? '',
          sourceTitle: 'Common words',
          sourceId: '',
          pitch: [],
        })
      }
      toast(`Added ${picks.length} new ${picks.length === 1 ? 'word' : 'words'}`)
      void client.invalidateQueries({ queryKey: ['jp'] })
    } catch (problem) {
      setCards([])
      toast((problem as Error).message, 'danger')
    } finally {
      adding.current = false
    }
  }

  function studyMore() {
    setCards(null)
    setIndex(0)
    setLog([])
    setRevealed(false)
    setSince(Date.now())
    checking.current = true
    void client.invalidateQueries({ queryKey: ['jp', 'due'] })
  }

  async function grade(rating: Rating) {
    if (!card || saving) return
    setSaving(true)
    try {
      await reviewJpCard(card.id, rating)
      setLog((previous) => [...previous, rating])
      setRevealed(false)
      setIndex((value) => value + 1)
      if (cards && index + 1 >= cards.length) void client.invalidateQueries({ queryKey: ['jp'] })
    } catch (problem) {
      toast((problem as Error).message, 'danger')
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!card) return
      if (event.key === ' ' && !revealed) {
        event.preventDefault()
        setRevealed(true)
      } else if (revealed && ['1', '2', '3', '4'].includes(event.key)) {
        void grade(Number(event.key) as Rating)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (isLoading || cards === null) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Spinner />
      </div>
    )
  }

  if (cards.length === 0) {
    return (
      <StudyFrame title="Japanese review" onExit={() => navigate('/')}>
        <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col items-center justify-center text-center">
          <p className="text-[40px]">休</p>
          <h1 className="mt-4 text-[24px] font-bold tracking-tight">Nothing due</h1>
          <p className="mt-2 text-[14.5px] text-muted">Read some Japanese and make a card. It shows up here.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button onClick={() => navigate('/')}>Library</Button>
            <Button variant="primary" onClick={() => navigate('/read')}>
              Immerse
            </Button>
            <Button onClick={studyMore}>Study more</Button>
          </div>
          <p className="mt-3 max-w-[420px] text-[12.5px] text-faint">
            Study more checks for cards due now. If there are none, it adds {NEW_WORDS} new words from the most common
            words, each in a sentence that uses words you know.
          </p>
        </div>
      </StudyFrame>
    )
  }

  if (done) {
    const again = log.filter((rating) => rating === 1).length
    const accuracy = log.length ? Math.round(((log.length - again) / log.length) * 100) : 0
    return (
      <StudyFrame title="Japanese review" progress={1} onExit={() => navigate('/')}>
        <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col items-center justify-center text-center">
          <p className="text-[13px] font-medium uppercase tracking-wide text-faint">Session complete</p>
          <p className="mt-3 text-[44px] font-bold tabular-nums">{log.length}</p>
          <p className="text-[14px] text-muted">cards reviewed</p>
          <div className="mt-6 grid w-full grid-cols-2 gap-3">
            <div className="rounded-card bg-surface p-4 shadow-card">
              <p className="text-[22px] font-bold tabular-nums">{accuracy}%</p>
              <p className="text-[12.5px] text-muted">remembered</p>
            </div>
            <div className="rounded-card bg-surface p-4 shadow-card">
              <p className="text-[22px] font-bold tabular-nums">{again}</p>
              <p className="text-[12.5px] text-muted">again</p>
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <Button onClick={() => navigate('/')}>Library</Button>
            <Button variant="primary" onClick={studyMore}>
              Study more
            </Button>
          </div>
        </div>
      </StudyFrame>
    )
  }

  if (!card) return null

  return (
    <StudyFrame
      title="Japanese review"
      progress={index / cards.length}
      onExit={() => navigate('/')}
      right={<span className="text-[13px] tabular-nums text-muted">{index + 1} / {cards.length}</span>}
    >
      <AnimatePresence mode="wait">
        <motion.div
          key={card.id}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto flex w-full max-w-[620px] flex-1 flex-col justify-center py-4"
        >
          <p className="text-center text-[12.5px] font-medium uppercase tracking-wide text-faint">What does this word mean?</p>
          <p className="mt-3 text-center text-[32px] font-bold tracking-tight">{card.word || card.lemma}</p>
          {card.sentence && <p className="mt-7 text-center text-[18px] leading-[1.9] text-fg sm:text-[19px]">{<Highlighted sentence={card.sentence} target={card.word || card.lemma} />}</p>}
          {(card.sourceTitle || card.custom) && (
            <p className="mt-2 text-center text-[12.5px] text-faint">{card.custom ? 'My card' : card.sourceTitle}</p>
          )}

          {revealed ? (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-7">
              {translation && <p className="mb-3 text-center text-[13.5px] leading-relaxed text-muted">{translation}</p>}
              {card.hasImage && (
                <img
                  src={`/api/jp/cards/${card.id}/image`}
                  alt=""
                  className="mx-auto mb-3 max-h-[280px] max-w-full rounded-card object-contain shadow-card"
                />
              )}
              {card.hasAudio && (
                <audio key={card.id} controls autoPlay src={`/api/jp/cards/${card.id}/audio`} className="mb-3 w-full" />
              )}
              <div className="rounded-card bg-surface p-5 shadow-card">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[20px] font-semibold">{card.lemma}</p>
                  {card.pos.length > 0 && <span className="text-[12.5px] text-muted">{posLabels(card.pos).join(' · ')}</span>}
                </div>
                {card.reading && <p className="mt-1 text-[13px] text-muted">{card.reading}</p>}
                {card.pitch && card.pitch.length > 0 && (
                  <div className="mt-3">
                    <PitchAccent reading={card.reading} accents={card.pitch} />
                  </div>
                )}
                <p className="mt-3 text-[16px] leading-relaxed">{card.meaning}</p>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {RATINGS.map((rating) => {
                  const preview = schedule(card, rating, Date.now())
                  return (
                    <button
                      key={rating}
                      type="button"
                      disabled={saving}
                      onClick={() => void grade(rating)}
                      className={`flex h-16 flex-col items-center justify-center gap-0.5 rounded-control border text-[13.5px] font-semibold transition-colors disabled:opacity-60 ${GRADE_CLASS[rating]}`}
                    >
                      <span>{RATING_LABELS[rating]}</span>
                      <span className="text-[11.5px] font-normal opacity-80">{formatInterval(preview.intervalDays)}</span>
                    </button>
                  )
                })}
              </div>
              <p className="mt-3 text-center text-[12px] text-faint">Keys 1–4. Repeat shows this card again in 10 minutes.</p>
            </motion.div>
          ) : (
            <Button variant="primary" className="mt-8 self-center" onClick={() => setRevealed(true)}>
              Show answer
            </Button>
          )}
        </motion.div>
      </AnimatePresence>
    </StudyFrame>
  )
}
