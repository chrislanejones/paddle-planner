import { useEffect, useState } from 'react'

const MESSAGES = {
  1: 'Location permission is off. Allow it for this site in the browser settings to see where you are.',
  2: 'Your position is unavailable right now. Open sky helps the GPS.',
  3: 'Still waiting for a GPS fix.',
}

// Watches the device position while `enabled`. Turning it off stops the watch, so tracking ends when the paddler
// says so. status: 'off' | 'locating' | 'on' | 'error'. A fix is a reference point, not marine navigation.
export function useGeolocation(enabled) {
  const [state, setState] = useState({ status: 'off', position: null, error: '' })
  useEffect(() => {
    if (!enabled) { setState({ status: 'off', position: null, error: '' }); return undefined }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setState({ status: 'error', position: null, error: 'This browser cannot share your location.' })
      return undefined
    }
    setState(s => ({ ...s, status: s.position ? 'on' : 'locating', error: '' }))
    const id = navigator.geolocation.watchPosition(
      ({ coords, timestamp }) => setState({
        status: 'on', error: '',
        position: { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, heading: coords.heading, at: timestamp },
      }),
      error => setState(s => ({
        // A timeout keeps the last fix and keeps watching; a refusal ends it.
        status: error.code === 1 ? 'error' : s.position ? 'on' : error.code === 3 ? 'locating' : 'error',
        position: error.code === 1 ? null : s.position,
        error: MESSAGES[error.code] ?? 'Location failed.',
      })),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [enabled])
  return state
}
