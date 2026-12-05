import { useEffect, useState } from 'react'

// Keeps the screen on while `enabled`, with the Screen Wake Lock API. The browser drops the lock whenever the page
// is hidden, so it is asked for again when the page comes back. state: 'off' | 'on' | 'error'.
export function useWakeLock(enabled) {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator
  const [state, setState] = useState('off')
  useEffect(() => {
    if (!enabled || !supported) { setState('off'); return undefined }
    let sentinel = null
    let stopped = false
    const acquire = async () => {
      if (document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return
      try {
        const lock = await navigator.wakeLock.request('screen')
        if (stopped) { lock.release().catch(() => {}); return }
        sentinel = lock
        setState('on')
        lock.addEventListener('release', () => { if (!stopped) setState('off') })
      } catch {
        if (!stopped) setState('error') // low battery mode or a browser policy said no
      }
    }
    acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', acquire)
      sentinel?.release().catch(() => {})
    }
  }, [enabled, supported])
  return { supported, state }
}
