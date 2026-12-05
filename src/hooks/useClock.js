import { useEffect, useState } from 'react'

// The current time, ticking while the app is open. App.jsx used to read the clock once at load, so the chart's
// "now" marker and the trip countdowns froze; this keeps them moving. A phone that wakes from sleep jumps straight
// to the right time instead of waiting for the next tick.
export function useClock(interval = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const timer = setInterval(tick, interval)
    const wake = () => { if (document.visibilityState === 'visible') tick() }
    document.addEventListener('visibilitychange', wake)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', wake) }
  }, [interval])
  return now
}
