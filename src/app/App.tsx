import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'

import { Shell } from './components/Shell'
import { forgetGuest } from './lib/guest'
import { flushOffline } from './lib/offline/sync'
import { applyTheme, readTheme } from './lib/theme'
import { Spinner, ToastProvider } from './components/ui'
import { ApiError, useMe } from './lib/api'
import { CreateCard } from './pages/CreateCard'
import { Deck } from './pages/Deck'
import { Flashcards } from './pages/Flashcards'
import { Immerse } from './pages/Immerse'
import { Learn } from './pages/Learn'
import { Library } from './pages/Library'
import { Match } from './pages/Match'
import { Read } from './pages/Read'
import { Review } from './pages/Review'
import { Settings } from './pages/Settings'
import { SetupNeeded, SignIn } from './pages/SignIn'
import { StatsPage } from './pages/Stats'
import { Vocabulary, VocabularyGroup } from './pages/Vocabulary'
import { Words } from './pages/Words'

const client = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 } } })

/** Keeps the saved look, and follows the device while the choice is "System". */
function ThemeBridge() {
  useEffect(() => {
    applyTheme(readTheme())
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme(readTheme())
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  return null
}

/** Sends changes saved on the device when the app starts and when the network returns. */
function OfflineBridge() {
  const me = useMe()
  // A signed-in visitor no longer needs the device's guest id.
  useEffect(() => {
    if (me.data && !me.data.guest) forgetGuest()
  }, [me.data])
  useEffect(() => {
    const sync = () => {
      void flushOffline().then((sent) => {
        if (sent > 0) void client.invalidateQueries()
      })
    }
    sync()
    window.addEventListener('online', sync)
    return () => window.removeEventListener('online', sync)
  }, [])
  return null
}

function Gate() {
  const me = useMe()
  if (me.isLoading) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Spinner />
      </div>
    )
  }
  if (me.error instanceof ApiError && me.error.status === 401) return <SignIn />
  if (me.error) return <SetupNeeded message={me.error.message} />
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Library />} />
        <Route path="decks/:id" element={<Deck />} />
        <Route path="read" element={<Immerse />} />
        <Route path="read/:id" element={<Read />} />
        <Route path="create" element={<CreateCard />} />
        <Route path="jp/vocab" element={<Vocabulary />} />
        <Route path="jp/vocab/:id" element={<VocabularyGroup />} />
        <Route path="jp/words" element={<Words />} />
        <Route path="stats" element={<StatsPage />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="decks/:id/flashcards" element={<Flashcards />} />
      <Route path="decks/:id/learn" element={<Learn />} />
      <Route path="decks/:id/match" element={<Match />} />
      <Route path="jp/review" element={<Review />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export function App() {
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ThemeBridge />
        <OfflineBridge />
        <BrowserRouter>
          <Gate />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  )
}
