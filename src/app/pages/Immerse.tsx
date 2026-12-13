import { ArrowRight, FileText, Sparkles, Trash2, Upload } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'

import { Button, Card, EmptyState, Field, Input, Skeleton, Textarea, useFieldId, useToast } from '../components/ui'
import { useApiMutation } from '../lib/api'
import { relativeTime } from '../lib/format'
import { createJpSource, deleteJpSource, useJpSources } from '../lib/jp/api'
import { detectKind, type SourceKind } from '../lib/jp/subtitles'

function FieldInput(props: React.ComponentPropsWithoutRef<typeof Input>) {
  const id = useFieldId()
  return <Input id={id} {...props} />
}
function FieldTextarea(props: React.ComponentPropsWithoutRef<typeof Textarea>) {
  const id = useFieldId()
  return <Textarea id={id} {...props} />
}

export function Immerse() {
  const navigate = useNavigate()
  const toast = useToast()
  const { data, isLoading } = useJpSources()
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [kind, setKind] = useState<SourceKind>('text')
  const [fileName, setFileName] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const create = useApiMutation(createJpSource, ['jp'], {
    onSuccess: (result) => {
      toast('Text opened')
      navigate(`/read/${result.source.id}`)
    },
  })
  const remove = useApiMutation(deleteJpSource, ['jp'], { onSuccess: () => toast('Removed') })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!content.trim()) return
    create.mutate({ title: title.trim() || fileName || 'Untitled text', text: content, kind })
  }

  async function loadFile(file: File) {
    const text = await file.text()
    setContent(text)
    setKind(detectKind(file.name, text))
    setFileName(file.name)
    if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ''))
  }

  async function loadSample() {
    try {
      const text = await (await fetch('/sample.ja.srt')).text()
      setContent(text)
      setKind('srt')
      setFileName('sample.ja.srt')
      setTitle('Sample: はじめての東京')
    } catch {
      toast('The sample file did not load.', 'danger')
    }
  }

  const sentences = content ? Math.max(1, content.split(/\n+/).filter((line) => line.trim() && !/^\d+$/.test(line.trim()) && !line.includes('-->')).length) : 0

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold tracking-[-0.02em]">Immerse</h1>
          <p className="mt-1 text-[14.5px] text-muted">Paste Japanese text or a subtitle file. Click any word to look it up and make a card.</p>
        </div>
        <Button onClick={loadSample}>
          <Sparkles />
          Use the sample
        </Button>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card className="p-5">
          <form onSubmit={submit} className="grid gap-4">
            <Field label="Title" hint="The show or video name. It is saved on every card you make from this text.">
              <FieldInput value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Episode 1" />
            </Field>
            <Field label="Text" hint="Paste Japanese, or choose an .srt or .vtt subtitle file below.">
              <FieldTextarea
                value={content}
                onChange={(event) => {
                  setContent(event.target.value)
                  setKind(detectKind(fileName, event.target.value))
                }}
                className="min-h-[180px] text-[14px]"
                placeholder={'すみません、駅はどこですか。\nこの電車は東京に行きますか。'}
              />
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <input
                  ref={fileInput}
                  type="file"
                  accept=".srt,.vtt,.txt,text/plain"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) void loadFile(file)
                    event.target.value = ''
                  }}
                />
                <Button onClick={() => fileInput.current?.click()}>
                  <Upload />
                  Choose a file
                </Button>
                {fileName && <span className="max-w-[180px] truncate text-[12.5px] text-faint">{fileName}</span>}
              </div>
              <span className="text-[12.5px] text-faint">{sentences > 0 ? `${sentences} lines` : 'Nothing pasted yet'}</span>
            </div>
            {create.error && <p className="text-[13px] text-danger">{create.error.message}</p>}
            <Button type="submit" variant="primary" loading={create.isPending} disabled={!content.trim()}>
              Open in reader
            </Button>
          </form>
        </Card>

        <Card className="flex flex-col p-5">
          <h2 className="text-[14px] font-semibold">Your texts</h2>
          <div className="mt-3 flex flex-col gap-2">
            {isLoading && Array.from({ length: 3 }).map((_, index) => <Skeleton key={index} className="h-16 rounded-tile" />)}
            {data?.items.map((source) => (
              <div key={source.id} className="group flex items-center gap-3 rounded-tile border border-line px-3 py-2.5">
                <FileText className="size-4 shrink-0 text-faint" />
                <Link to={`/read/${source.id}`} className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium">{source.title}</span>
                  <span className="block text-[12px] text-faint">
                    {source.kind.toUpperCase()} · {source.characters.toLocaleString()} characters · {relativeTime(source.createdAt)}
                  </span>
                </Link>
                <button
                  type="button"
                  aria-label={`Delete ${source.title}`}
                  onClick={() => remove.mutate(source.id)}
                  className="grid size-8 place-items-center rounded-tile text-faint opacity-0 transition-opacity hover:bg-surface-2 hover:text-danger group-hover:opacity-100"
                >
                  <Trash2 className="size-4" />
                </button>
                <Link to={`/read/${source.id}`} aria-label="Open" className="grid size-8 place-items-center rounded-tile text-faint hover:bg-surface-2 hover:text-fg">
                  <ArrowRight className="size-4" />
                </Link>
              </div>
            ))}
            {data && data.items.length === 0 && (
              <EmptyState icon={<FileText />} title="No texts yet" description="Paste a subtitle file or use the sample to start reading." />
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}
