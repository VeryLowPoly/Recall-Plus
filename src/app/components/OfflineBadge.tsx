import { useEffect, useState } from 'react'

import { outboxCount, subscribeOffline } from '../lib/offline/store'

/** Network state and how many changes still wait to be sent. */
export function useOfflineStatus() {
  const [online, setOnline] = useState(() => navigator.onLine)
  const [pending, setPending] = useState(0)

  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine)
      void outboxCount().then(setPending)
    }
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    const unsubscribe = subscribeOffline(update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      unsubscribe()
    }
  }, [])

  return { online, pending }
}

/** Shows "Offline" or the number of changes that still have to reach the server. */
export function OfflineBadge() {
  const { online, pending } = useOfflineStatus()
  if (online && pending === 0) return null
  const label = online ? `${pending} to sync` : pending > 0 ? `Offline · ${pending}` : 'Offline'
  return (
    <span
      title={online ? 'Changes saved on this device are being sent.' : 'Progress is saved on this device. It sends when you are back online.'}
      className="inline-flex h-9 items-center rounded-control bg-surface-2 px-3 text-[12.5px] font-semibold text-muted"
    >
      {label}
    </span>
  )
}
