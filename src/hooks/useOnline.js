import { useEffect, useState } from 'react'

// navigator.onLine only knows whether there is a network at all, not whether NOAA answers; a "true" here can still
// mean one bar of signal. The forecast loaders handle that case by falling back to saved data.
export function useOnline() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false)
  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false)
    addEventListener('online', up)
    addEventListener('offline', down)
    return () => { removeEventListener('online', up); removeEventListener('offline', down) }
  }, [])
  return online
}
