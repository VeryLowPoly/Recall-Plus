import { ArrowLeft, Eye, EyeOff, Loader2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'

import { JapaneseSentence } from '../components/JapaneseSentence'
import { WordPopup } from '../components/WordPopup'
import { Button, Spinner } from '../components/ui'
import { useJpSource, useJpVocab } from '../lib/jp/api'
import { indexVocab, knownShare } from '../lib/jp/states'
import { textToSentences } from '../lib/jp/subtitles'
import { tokenizeSentences, type JpToken } from '../lib/jp/tokenize'

export function Read() {
  const { id } = useParams()
  const { data, isLoading, error } = useJpSource(id)
  const vocabQuery = useJpVocab()
  const [sentences, setSentences] = useState<JpToken[][] | null>(null)
  const [tokenizeError, setTokenizeError] = useState('')
  const [furigana, setFurigana] = useState(true)
  const [selected, setSelected] = useState<{ token: JpToken; sentence: string } | null>(null)
  const startedFor = useRef<string | null>(null)

  useEffect(() => {
    if (!data || startedFor.current === data.source.id) return
    startedFor.current = data.source.id
    setSentences(null)
    setTokenizeError('')
    tokenizeSentences(textToSentences(data.source.text))
      .then(setSentences)
      .catch((problem: Error) => {
        startedFor.current = null
        setTokenizeError(problem.message || 'The Japanese tokenizer did not load.')
      })
  }, [data])

  const index = useMemo(() => indexVocab(vocabQuery.data), [vocabQuery.data])
  const share = useMemo(() => (sentences ? knownShare(sentences, index) : null), [sentences, index])

  if (isLoading) {
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <Spinner />
      </div>
    )
  }
  if (error || !data) {
    return (
      <div className="mx-auto max-w-[560px] py-16 text-center">
        <p className="text-[15px] font-medium">This text did not load</p>
        <p className="mt-1 text-[13.5px] text-muted">{error?.message ?? 'It may have been deleted.'}</p>
        <Link to="/read" className="mt-5 inline-flex text-[14px] font-medium text-accent">
          Back to Immerse
        </Link>
      </div>
    )
  }

  return (
    <div>
      <Link to="/read" className="inline-flex h-8 items-center gap-1.5 text-[13.5px] text-muted hover:text-fg">
        <ArrowLeft className="size-4" />
        Immerse
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.02em]">{data.source.title}</h1>
          <p className="mt-1 text-[14.5px] text-muted">
            {share
              ? `You know ${share.percent}% of the words in this file (${share.known} of ${share.total}).`
              : sentences
                ? 'Counting the words you know…'
                : 'Loading the Japanese dictionary…'}
          </p>
        </div>
        <Button onClick={() => setFurigana((value) => !value)}>
          {furigana ? <EyeOff /> : <Eye />}
          {furigana ? 'Hide furigana' : 'Show furigana'}
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-[4px] bg-accent-soft px-1.5 py-0.5 text-accent-deep">unknown</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-[4px] bg-warning-soft px-1.5 py-0.5 text-warning">learning</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-[4px] px-1.5 py-0.5 text-fg">known</span>
        </span>
        <span className="text-faint">Click a word to look it up.</span>
      </div>

      {tokenizeError && (
        <div className="mt-8 rounded-card border border-line bg-surface p-6 text-center">
          <p className="text-[14px] font-medium">The Japanese text did not load</p>
          <p className="mt-1 text-[13px] text-muted">{tokenizeError}</p>
          <Button className="mt-4" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </div>
      )}

      {!sentences && !tokenizeError && (
        <div className="mt-10 flex flex-col items-center gap-3 text-center">
          <Loader2 className="size-5 animate-spin text-faint" />
          <p className="text-[13.5px] text-muted">The first load downloads the Japanese dictionary. It is cached after that.</p>
        </div>
      )}

      {sentences && (
        <div className="mt-8 max-w-[760px] space-y-3">
          {sentences.map((tokens, sentenceIndex) => (
            <p key={sentenceIndex} className="text-[19px] leading-[2.5] sm:text-[21px]">
              <JapaneseSentence
                tokens={tokens}
                vocab={index}
                furigana={furigana}
                onWord={(token) => setSelected({ token, sentence: tokens.map((item) => item.surface).join('') })}
              />
            </p>
          ))}
        </div>
      )}

      <WordPopup
        open={Boolean(selected)}
        token={selected?.token ?? null}
        sentence={selected?.sentence ?? ''}
        sourceTitle={data.source.title}
        sourceId={data.source.id}
        vocab={vocabQuery.data}
        onClose={() => setSelected(null)}
      />
    </div>
  )
}
