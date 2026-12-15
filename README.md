# Study app

A flashcard study app in the spirit of Quizlet: a library of decks, three study
modes (flashcards, multiple-choice learn and a timed match game), per-card
mastery with a light spaced-repetition schedule, streaks, and a progress page
with an activity heatmap and accuracy history. Cards can carry an image. It
runs on Freebuff Sites with Sign in with Freebuff, D1 for data and R2 for
images, and everything is scoped to the signed-in user.

The product name is `BRAND` in `src/shared/types.ts`; change it once.

## Run it

```sh
bun install
bun run dev        # http://localhost:5173 with local D1 and R2 (Miniflare)
bun run build      # dist/client (assets) + dist/study/index.js (Worker)
```

On localhost without a `FREEBUFF_CLIENT_ID`, the app signs you in as a local
development user so everything works before auth is provisioned. A new
account starts empty: no decks, no due cards and no streak. Settings can add
the three sample decks or clear everything.

A visitor does not need an account to begin. On first launch the app makes a
random guest id and saves it in the browser (`localStorage`, key
`recall.guest`). Every request sends it in the `x-recall-guest` header, so the
guest has no expiry and the app opens at an empty library. The server also sets a
`recall_guest` cookie as a fallback for links that cannot send headers. Settings
offers optional sign-in. Signing in from the same browser moves the guest's
decks, cards, reviews and Japanese cards to the account, then deletes the guest
and forgets the device id. Clearing the browser's site data starts a new, empty
guest.

## Connect it to Freebuff

1. `sites_create`, then `sites_add_storage` for D1 named `DB` and R2 named `FILES`.
2. `sites_enable_auth` (pass `http://localhost:5173` as the local origin while
   developing). Copy the development variables into `.dev.vars` (see
   `.dev.vars.example`) to use real accounts locally.
3. `bun run build`, then `sites_deploy` with `deploy.json`.

## Where things are

- `src/worker/` is the Hono API. `db.ts` owns the schema (created on first
  request) and the streak maths, `seed.ts` the sample decks, `auth.ts` the
  Freebuff integration and the loopback-only development user,
  `routes/decks.ts` decks, cards, images and session recording (where mastery
  and due dates are updated), `routes/account.ts` the profile and stats.
- `src/app/` is the React app. `pages/Flashcards.tsx`, `Learn.tsx` and
  `Match.tsx` are the study modes; each ends in `components/Summary.tsx`,
  which records the session once. `components/ui.tsx` holds the primitives.
- `src/styles.css` holds the design tokens. Everything rounded is a squircle
  via `corner-shape`; true circles use the `round` class.

## Japanese immersion

`/read` takes pasted Japanese or an `.srt`/`.vtt` file. A kuromoji tokenizer runs
in the browser, so the reader can show furigana and colour each word as known,
learning or unknown. A click opens a lookup with the dictionary form, reading,
part of speech, English meanings, pitch accent and kanji detail. From there the
learner can make a sentence card, which goes into `/jp/review` and is scheduled
with FSRS-5 (`src/shared/fsrs.ts`). `/jp/words` lists cards and known words,
shows the 常用 kanji used in them and exports everything as CSV. Known words
count towards the header streak, and the Japanese numbers appear on Progress.

The offline data in `public/dict` is built once by `bun run dict:build` from
the full JMdict, KANJIDIC2, Kanjium pitch accents and the kuromoji IPADIC
dictionary. The full dictionary is about 25 MB of JSON, so a phone downloads it
once, on the first lookup, and the browser caches it after that. The output is
committed, so running and deploying the app needs no download. Licences are in
`public/dict/LICENCE.txt` and in Settings.

When nothing is due, "Study more" on `/jp/review` adds five new words from the
most common Japanese words, in frequency order. Each card gets a short example
sentence from Tatoeba whose other words are already known, so the card has one
new word, and the English of that sentence when Tatoeba has one.
`bun run dict:study` rebuilds that deck (`public/dict/study.json`) from
`scripts/data/jp-frequency.txt` (a wordfreq snapshot), Tatoeba Japanese
sentences and the committed dictionary. `scripts/jp-translations.mjs` adds the
English from the Tatoeba Japanese-English links to `public/dict/translations.json`,
which the review card uses to show a sentence translation after the flip.

The Vocabulary tab (`/jp/vocab`) lists 27 groups of everyday words, such as
days of the week, animals, food, clothes, shopping, actions and describing
words. A Counting words section holds the counters (一つ, 一匹, 一台), the days
of the week, the days of the month, the big numbers (百, 二百, 三千) and
counting time (一時間, 一週間). The groups sit under headings (Everyday life, People, The
world and so on), and a search box finds a group or a word inside any group.
Each group shows its words with an example sentence and its English, plus a
search box for the group, and a button adds the words the learner lacks as
cards. A sentence where
the word is the only group word is used when one exists, so a big group still
reads clearly.

`bun run dict:groups` rebuilds `public/dict/groups.json` from the hand-written
lists in `scripts/data/jp-groups.json`, the same Tatoeba sentences and the
dictionary. Write `象|ぞう` in a list to choose a reading when a word has more
than one, and name a `section` to place the group under a heading. A word is
left out when the dictionary has no entry for it or no sentence uses it; the
build prints those words. Keep the lists to common, everyday words, and add new
words in the order a learner meets them.

The Create tab (`/create`) has a form like Immerse: a target word, an example
sentence, a description, and optional image and audio files. The word and
sentence show on the front of the card in Review. The description, image and
audio show on the back after Show answer. Files live in R2 and are removed when
the card or the library is deleted. Custom cards are listed in Create and Words
and are scheduled like every other Japanese card.

## Offline use

A production build registers the service worker in `public/sw.js`. It keeps the
pages and files that have been loaded, so the app opens again with no network.
Study data is mirrored on the device by `src/app/lib/offline`: the last due list,
vocab list, overview and profile, plus a queue of changes. Cards, reviews, known
marks and deletes made offline are applied on the device with the same FSRS code
and sent to the server in order when the network returns or the app starts. The
header shows "Offline · N" or "N to sync" while changes wait. The development
server does not register the worker, because it changes files on every edit.

Limits: the first visit needs a network. If a card is graded offline and the
change sits in the queue for days, the server schedules it from when the grade
arrives, so the interval can differ a little from the device's own estimate.

## Security notes

Every `/api/*` route requires a signed-in user and scopes queries by
`owner_sub`. Mutations must be same-origin. Images are addressed by card row,
never by R2 key. Personalised responses are `Cache-Control: private, no-store`.
