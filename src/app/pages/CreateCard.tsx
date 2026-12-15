import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Image as ImageIcon, Music, Plus, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'

import type { JpCard } from '../../shared/jp'
import { Button, Card, EmptyState, Field, Input, Skeleton, Textarea, useFieldId, useToast } from '../components/ui'
import { useApiMutation, useMe } from '../lib/api'
import { createJpCard, deleteJpCard, uploadJpCardMedia, useJpCustom } from '../lib/jp/api'

function FieldInput(props: React.ComponentPropsWithoutRef<typeof Input>) {
  const id = useFieldId()
  return <Input id={id} {...props} />
}
function FieldTextarea(props: React.ComponentPropsWithoutRef<typeof Textarea>) {
  const id = useFieldId()
  return <Textarea id={id} {...props} />
}

function sizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function MediaPick({
  kind,
  file,
  onChange,
  disabled,
}: {
  kind: 'image' | 'audio'
  file: File | null
  onChange: (file: File | null) => void
  disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  useEffect(() => {
    if (!file || kind !== 'image') {
      setPreview(null)
      return
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file, kind])
  const label = kind === 'image' ? 'Image' : 'Audio'
  const hint =
    kind === 'image' ? 'PNG, JPEG, WebP or GIF, up to 4 MB.' : 'MP3, M4A, WAV, OGG, WebM, AAC or FLAC, up to 10 MB.'
  return (
    <div className="rounded-tile border border-dashed border-line-strong p-3">
      <div className="flex items-center gap-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-tile bg-surface-2 text-muted">
          {kind === 'image' ? <ImageIcon className="size-4" /> : <Music className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium">{label}</p>
          <p className="truncate text-[11.5px] text-faint">{file ? `${file.name} · ${sizeLabel(file.size)}` : hint}</p>
        </div>
      </div>
      {preview && <img src={preview} alt="Selected card image" className="mt-3 h-24 w-full rounded-tile object-cover" />}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          accept={kind === 'image' ? 'image/png,image/jpeg,image/webp,image/gif' : 'audio/*,.mp3,.m4a,.wav,.ogg,.webm,.aac,.flac'}
          className="hidden"
          onChange={(event) => {
            const picked = event.target.files?.[0]
            if (picked) onChange(picked)
            event.target.value = ''
          }}
        />
        <Button size="sm" disabled={disabled} onClick={() => input.current?.click()}>
          <Upload />
          {file ? `Change ${label.toLowerCase()}` : `Choose ${label.toLowerCase()}`}
        </Button>
        {file && (
          <Button size="sm" variant="ghost" aria-label={`Remove ${label.toLowerCase()}`} onClick={() => onChange(null)}>
            <X />
            Remove
          </Button>
        )}
      </div>
    </div>
  )
}

export function CreateCard() {
  const toast = useToast()
  const client = useQueryClient()
  const { data: me } = useMe()
  const { data, isLoading } = useJpCustom()
  const [word, setWord] = useState('')
  const [sentence, setSentence] = useState('')
  const [description, setDescription] = useState('')
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [audioFile, setAudioFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const remove = useApiMutation(deleteJpCard, ['jp'], { onSuccess: () => toast('Card deleted') })
  const ready = Boolean(word.trim() && description.trim())
  const filesDisabled = Boolean(me && !me.capabilities.files)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!ready || busy) return
    if ((imageFile || audioFile) && filesDisabled) {
      setError('File storage is not connected yet. The card can be saved without media.')
      return
    }
    if ((imageFile || audioFile) && !navigator.onLine) {
      setError('Connect to the internet to upload an image or audio file.')
      return
    }
    setBusy(true)
    setError(null)
    let created: { card: JpCard; existed: boolean } | null = null
    try {
      created = await createJpCard({
        lemma: word.trim(),
        reading: '',
        meaning: description.trim(),
        pos: [],
        word: word.trim(),
        sentence: sentence.trim(),
        sourceTitle: '',
        sourceId: '',
        pitch: [],
        custom: true,
      })
      if (imageFile) await uploadJpCardMedia(created.card.id, 'image', imageFile)
      if (audioFile) await uploadJpCardMedia(created.card.id, 'audio', audioFile)
      setWord('')
      setSentence('')
      setDescription('')
      setImageFile(null)
      setAudioFile(null)
      const local = !navigator.onLine || created.card.id.startsWith('local-')
      toast(local ? 'Card saved on this device' : created.existed ? 'Card updated' : 'Card created')
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      if (created) void client.invalidateQueries({ queryKey: ['jp'] })
      setBusy(false)
    }
  }

  const cards = data?.items ?? []

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.02em]">Create</h1>
          <p className="mt-1 text-[14.5px] text-muted">
            Make your own card. The word and example sentence show on the front. The description, image and audio show
            on the back after you reveal the answer in Review.
          </p>
        </div>
      </div>

      <div className="mt-6 grid items-start gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card className="p-5">
          <form onSubmit={submit} className="grid gap-4">
            <Field label="Target word" hint="The word on the front of the card.">
              <FieldInput
                value={word}
                onChange={(event) => setWord(event.target.value)}
                placeholder="食べる"
                maxLength={60}
              />
            </Field>
            <Field label="Example sentence" hint="Optional. It shows under the word on the front.">
              <FieldTextarea
                value={sentence}
                onChange={(event) => setSentence(event.target.value)}
                className="min-h-[84px] text-[14px]"
                placeholder="毎朝、朝ごはんを食べる。"
                maxLength={500}
              />
            </Field>
            <Field label="Description" hint="What the word means or a note. It shows on the back.">
              <FieldTextarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="min-h-[100px] text-[14px]"
                placeholder="to eat"
                maxLength={600}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <MediaPick kind="image" file={imageFile} onChange={setImageFile} disabled={filesDisabled} />
              <MediaPick kind="audio" file={audioFile} onChange={setAudioFile} disabled={filesDisabled} />
            </div>
            {filesDisabled && (
              <p className="text-[12.5px] text-faint">File storage is not connected yet, so uploads are off. The card text still saves.</p>
            )}
            {error && <p className="text-[13px] text-danger">{error}</p>}
            <Button type="submit" variant="primary" loading={busy} disabled={!ready}>
              <Plus />
              Create card
            </Button>
          </form>
        </Card>

        <Card className="flex flex-col p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[14px] font-semibold">Your cards</h2>
            {data && <span className="text-[12.5px] text-faint">{cards.length} {cards.length === 1 ? 'card' : 'cards'}</span>}
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {isLoading && Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="h-16 rounded-tile" />)}
            {cards.map((card) => (
              <div key={card.id} className="group flex items-center gap-3 rounded-tile border border-line px-3 py-2.5">
                {card.hasImage ? (
                  <img
                    src={`/api/jp/cards/${card.id}/image`}
                    alt=""
                    className="size-11 shrink-0 rounded-tile object-cover"
                  />
                ) : (
                  <span className="grid size-11 shrink-0 place-items-center rounded-tile bg-surface-2 text-faint">
                    {card.hasAudio ? <Music className="size-4" /> : <ImageIcon className="size-4" />}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-[14px] font-medium">
                    <span className="truncate">{card.lemma}</span>
                    {card.hasAudio && <Music className="size-3.5 shrink-0 text-faint" />}
                  </p>
                  {card.sentence && <p className="truncate text-[12.5px] text-muted">{card.sentence}</p>}
                  <p className="truncate text-[12px] text-faint">{card.meaning}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Delete ${card.lemma}`}
                  onClick={() => remove.mutate(card.id)}
                  className="grid size-8 shrink-0 place-items-center rounded-tile text-faint transition-colors hover:bg-surface-2 hover:text-danger"
                >
                  <Trash2 className="size-4" />
                </button>
                <Link
                  to="/jp/review"
                  aria-label="Study in Review"
                  className="grid size-8 shrink-0 place-items-center rounded-tile text-faint transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  <ArrowRight className="size-4" />
                </Link>
              </div>
            ))}
            {data && cards.length === 0 && (
              <EmptyState
                icon={<ImageIcon />}
                title="No cards yet"
                description="Fill in the form to make your first card. It goes into Review right away."
              />
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}
