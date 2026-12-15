import { useState } from 'react'

import { Avatar, Badge, Button, ConfirmDialog, useToast } from '../components/ui'
import { api, useApiMutation, useMe } from '../lib/api'
import { cx } from '../lib/cx'
import { readTheme, saveTheme, type ThemeChoice } from '../lib/theme'

const THEMES: [ThemeChoice, string][] = [
  ['system', 'System'],
  ['light', 'Light'],
  ['dark', 'Dark'],
]

export function Settings() {
  const { data: me } = useMe()
  const toast = useToast()
  const [theme, setTheme] = useState<ThemeChoice>(readTheme)
  const [confirm, setConfirm] = useState<'reset' | 'clear' | null>(null)
  const keys = ['me', 'decks', 'deck', 'stats']
  const reset = useApiMutation(() => api('/account/reset', { method: 'POST' }), keys, {
    onSuccess: () => {
      setConfirm(null)
      toast('Sample decks restored')
    },
  })
  const clear = useApiMutation(() => api('/account/data', { method: 'DELETE' }), keys, {
    onSuccess: () => {
      setConfirm(null)
      toast('Library cleared')
    },
  })
  if (!me) return null

  return (
    <div className="mx-auto max-w-[640px]">
      <h1 className="text-[26px] font-bold tracking-[-0.02em]">Settings</h1>

      <section className="mt-8">
        <h2 className="text-[14px] font-semibold">Account</h2>
        <div className="mt-3 flex items-center gap-4 rounded-card bg-surface p-4 shadow-card">
          <Avatar name={me.guest ? 'Guest' : me.user.name ?? me.user.email ?? 'You'} hue={250} src={me.user.picture} size={48} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-medium">{me.guest ? 'Guest' : me.user.name ?? 'Signed in'}</p>
            <p className="truncate text-[13px] text-muted">
              {me.guest ? 'Progress is saved on this device.' : me.user.email ?? 'Signed in'}
            </p>
          </div>
          {me.guest ? (
            me.capabilities.auth === 'freebuff' && (
              <a
                href={`/auth/freebuff/signin?returnTo=${encodeURIComponent('/settings')}`}
                className="inline-flex h-9 shrink-0 items-center rounded-control bg-fg px-3.5 text-[13.5px] font-medium text-bg transition-opacity hover:opacity-90"
              >
                Sign in
              </a>
            )
          ) : me.capabilities.auth === 'freebuff' ? (
            <form method="post" action="/auth/freebuff/signout">
              <input type="hidden" name="returnTo" value="/" />
              <Button type="submit">Sign out</Button>
            </form>
          ) : (
            <Badge tone="warning">Development user</Badge>
          )}
        </div>
        {me.guest && me.capabilities.auth === 'freebuff' && (
          <p className="mt-2 text-[12.5px] text-faint">
            Sign in to use this progress on other devices. Your cards and reviews come with you. No password is needed.
          </p>
        )}
        {me.capabilities.auth === 'development' && <p className="mt-2 text-[12.5px] text-faint">Sign in with Freebuff is not configured yet. Run the app with FREEBUFF_CLIENT_ID set to use real accounts.</p>}
      </section>

      <section className="mt-8">
        <h2 className="text-[14px] font-semibold">Appearance</h2>
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-card bg-surface p-4 shadow-card">
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium">Theme</p>
            <p className="text-[12.5px] text-muted">Follow your device, or pick light or dark.</p>
          </div>
          <div className="flex rounded-control bg-surface-2 p-0.5" role="group" aria-label="Theme">
            {THEMES.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={theme === value}
                onClick={() => {
                  setTheme(value)
                  saveTheme(value)
                }}
                className={cx(
                  'h-8 rounded-[11px] px-3 text-[12.5px] font-medium transition-colors',
                  theme === value ? 'bg-surface text-fg shadow-card' : 'text-muted hover:text-fg',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-[14px] font-semibold">Connections</h2>
        <ul className="mt-3 divide-y divide-line rounded-card bg-surface shadow-card">
          {[
            ['Database', me.capabilities.database, 'D1 via the DB binding'],
            ['Card files', me.capabilities.files, 'R2 via the FILES binding (images and audio)'],
            ['Sign in with Freebuff', me.capabilities.auth === 'freebuff', 'FREEBUFF_CLIENT_ID'],
          ].map(([label, ok, detail]) => (
            <li key={label as string} className="flex h-13 items-center gap-3 px-4">
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium">{label}</span>
                <span className="block truncate text-[12px] text-faint">{detail}</span>
              </span>
              <Badge tone={ok ? 'success' : 'neutral'} dot>
                {ok ? 'Connected' : 'Not connected'}
              </Badge>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="text-[14px] font-semibold">Data</h2>
        <div className="mt-3 divide-y divide-line rounded-card bg-surface shadow-card">
          <div className="flex items-center gap-3 p-4">
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium">Restore sample decks</span>
              <span className="block text-[12.5px] text-muted">Replaces your library with the three starter decks.</span>
            </span>
            <Button onClick={() => setConfirm('reset')}>Restore</Button>
          </div>
          <div className="flex items-center gap-3 p-4">
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium">Export Japanese cards</span>
              <span className="block text-[12.5px] text-muted">A CSV file with word, reading, meaning, sentence and source. It imports into Anki.</span>
            </span>
            <a
              href="/api/jp/export.csv"
              className="inline-flex h-9 shrink-0 items-center rounded-control border border-line-strong bg-surface px-3.5 text-[13.5px] font-medium shadow-card hover:bg-surface-2"
            >
              Download
            </a>
          </div>
          <div className="flex items-center gap-3 p-4">
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium">Clear library</span>
              <span className="block text-[12.5px] text-muted">Deletes every deck, card and session. This cannot be undone.</span>
            </span>
            <Button variant="danger" onClick={() => setConfirm('clear')}>
              Clear
            </Button>
          </div>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-[14px] font-semibold">Dictionary data</h2>
        <p className="mt-3 rounded-card bg-surface p-4 text-[12.5px] leading-relaxed text-muted shadow-card">
          Words come from JMdict and kanji from KANJIDIC2 (Electronic Dictionary Research and Development Group, CC BY-SA 4.0). Pitch accent comes
          from Kanjium (CC BY-SA 4.0). The tokenizer uses kuromoji with IPADIC (Apache 2.0). The common word order comes from wordfreq (CC BY-SA 4.0)
          and the example sentences and their English translations from Tatoeba (CC BY 2.0 FR). Trimmed copies of these files ship with the app. They are free
          to use and share under the same licences.
        </p>
      </section>

      <ConfirmDialog open={confirm === 'reset'} onClose={() => setConfirm(null)} onConfirm={() => reset.mutate(undefined)} loading={reset.isPending} title="Restore sample decks?" description="Your current decks and progress are replaced." confirmLabel="Restore" />
      <ConfirmDialog open={confirm === 'clear'} onClose={() => setConfirm(null)} onConfirm={() => clear.mutate(undefined)} loading={clear.isPending} title="Clear your library?" description="Every deck, card, image, audio file and session is deleted." confirmLabel="Clear everything" />
    </div>
  )
}
