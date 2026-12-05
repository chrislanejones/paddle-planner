import { HOUR, fmtClock, fmtDay, fmtTripTime, valueAt, windAt } from './planner.js'

// Plan and trip state that must survive a refresh, a closed tab or a dead battery. Everything here is pure so it can
// be tested without a browser: the components read and write storage, this file decides what a saved value means.

export const PLAN_KEY = 'pp_plan_v1'
export const TRIP_KEY = 'pp_active_trip_v1'
export const DURATIONS = [1.5, 2, 3, 4, 5]
export const TABS = ['plan', 'map', 'tides', 'more']
// A started trip is kept this long after its planned return, so a late paddler still sees it after a refresh.
export const TRIP_GRACE = 6 * HOUR

// Reads a saved plan back against what exists now. A day that has passed, a route that is gone or a duration the
// picker no longer offers falls back to the default instead of leaving the planner in a state it cannot show.
export function restorePlan(saved, { days, routeIds, durations = DURATIONS }) {
  const plan = { day: days[0], duration: 3, routeId: null, turn: null, tab: 'plan' }
  if (!saved || typeof saved !== 'object') return plan
  // Only the seven days the day picker shows. A saved turn only means something on the day it was saved for.
  if (days.slice(0, 7).includes(saved.day)) {
    plan.day = saved.day
    if (Number.isFinite(saved.turn)) plan.turn = saved.turn
  }
  if (durations.includes(saved.duration)) plan.duration = saved.duration
  if (routeIds.includes(saved.routeId)) plan.routeId = saved.routeId
  if (TABS.includes(saved.tab)) plan.tab = saved.tab
  return plan
}

// Freezes what a trip needs to keep running with no signal: its times and the predictions and forecast around it,
// exactly as retrieved. Nothing is filled in: a gap in the data stays a gap.
export function tripSnapshot({ route, trip, day, duration, tidal, approx, events = [], dirs = null, wind = [], sun, sources = {}, forecastAt = null, windAt: windFetchedAt = null, now = Date.now() }) {
  const from = trip.launch - 12 * HOUR, to = trip.back + 12 * HOUR
  return {
    v: 1, startedAt: now,
    route: { id: route.id, name: route.name, ...(route.id === 'custom' ? { pts: route.pts } : {}) },
    day, duration, launch: trip.launch, turn: trip.turn, back: trip.back,
    tidal: Boolean(tidal), approx: Boolean(approx),
    events: events.filter(e => e.t >= from && e.t <= to),
    dirs,
    wind: wind.filter(w => w.end > trip.launch - HOUR && w.t < trip.back + TRIP_GRACE),
    sun: { rise: sun.rise, set: sun.set },
    sources, forecastAt, windFetchedAt,
  }
}

// A saved trip comes back only if it is whole and not long finished.
export function restoreTrip(saved, now = Date.now()) {
  if (!saved || typeof saved !== 'object' || saved.v !== 1) return null
  const { launch, turn, back } = saved
  if (![launch, turn, back].every(Number.isFinite) || !(launch <= turn && turn <= back)) return null
  if (typeof saved.route?.name !== 'string') return null
  if (now > back + TRIP_GRACE) return null
  const list = value => (Array.isArray(value) ? value.filter(x => x && Number.isFinite(x.t)) : [])
  const sun = saved.sun && Number.isFinite(saved.sun.rise) && Number.isFinite(saved.sun.set) ? saved.sun : null
  return { ...saved, events: list(saved.events), wind: list(saved.wind), sun, sources: saved.sources ?? {} }
}

// Which planned event comes next, how long until it, and how far along the current leg the paddler is.
export function tripPhase(trip, now) {
  const leg = (phase, label, at, start) => ({
    phase, label, at, remaining: at - now,
    progress: at > start ? Math.max(0, Math.min(1, (now - start) / (at - start))) : 1,
  })
  if (now < trip.launch) return leg('before', 'Launch', trip.launch, Math.min(trip.startedAt ?? now, trip.launch))
  if (now < trip.turn) return leg('out', trip.tidal ? 'Turnaround at slack' : 'Turnaround', trip.turn, trip.launch)
  if (now < trip.back) return leg('back', 'Planned return', trip.back, trip.turn)
  return { ...leg('over', 'Past planned return', trip.back, trip.turn), progress: 1 }
}

const pad = n => String(n).padStart(2, '0')
// 00:42:18. Time left rounds up so the clock reads 00:00:00 at the event, not a second early; time past rounds down.
export function fmtCountdown(ms) {
  let s = ms > 0 ? Math.ceil(ms / 1000) : Math.floor(-ms / 1000)
  const d = Math.floor(s / 86_400)
  s %= 86_400
  const hms = `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`
  return d ? `${d} d ${hms}` : hms
}

// "2 h 15 min", "45 min", "under 1 min".
export function fmtSpan(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60_000)
  if (minutes < 1) return 'under 1 min'
  const h = Math.floor(minutes / 60), m = minutes % 60
  if (!h) return `${m} min`
  return m ? `${h} h ${m} min` : `${h} h`
}

// How old a saved forecast is, in words a paddler reads at a glance.
export function ageLabel(at, now = Date.now()) {
  if (!Number.isFinite(at)) return 'age unknown'
  const minutes = Math.max(0, Math.round((now - at) / 60_000))
  if (minutes < 2) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 36) return `${hours} h ago`
  return `${Math.round(hours / 24)} days ago`
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
export const compass = deg => (Number.isFinite(deg) ? POINTS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16] : null)

// The predicted current at a moment, from the trip's saved events. Estimates from tide turns carry no speed.
export function currentAt(trip, now) {
  const v = valueAt(trip.events ?? [], now)
  if (v == null) return null
  const slack = Math.abs(v) < (trip.approx ? 0.15 : 0.2)
  const kind = slack ? 'slack' : v > 0 ? 'flood' : 'ebb'
  const dir = kind === 'flood' ? trip.dirs?.flood : kind === 'ebb' ? trip.dirs?.ebb : null
  return { kind, knots: trip.approx ? null : Math.abs(v), share: trip.approx ? Math.abs(v) : null, toward: Number.isFinite(dir) ? compass(dir) : null }
}

// The forecast wind for this hour, or null when the forecast has nothing for it. Null is "no data", never "calm".
export const windNow = (trip, now) => windAt(trip.wind ?? [], now)

// Where now sits in the day's light: before sunrise (and when it comes), daylight (and how much is left), or after
// sunset. Null when sun times are unknown.
export function daylight(sun, now) {
  if (!sun) return null
  if (now < sun.rise) return { kind: 'before', at: sun.rise }
  if (now < sun.set) return { kind: 'day', left: sun.set - now }
  return { kind: 'after' }
}

// A plain-text trip summary to share, copy or keep, built only from values that exist.
export function tripSummaryText({ route, day, duration, trip, tidal, approx, sun, wind, sources = {}, forecastAt, now = Date.now() }) {
  const lines = [`Paddle plan: ${route.name}`, fmtDay(day)]
  if (trip) {
    lines.push(
      `Launch ${fmtTripTime(trip.launch, day)} · Turn ${fmtTripTime(trip.turn, day)} · Return ${fmtTripTime(trip.back, day)} (${duration} hr round trip, Eastern time)`,
      tidal ? (approx ? 'Turn at slack, estimated from tide turns (can run 30 to 90 minutes off).' : 'Turn at predicted slack water.') : 'Not tidal water. Turn at the halfway point.',
    )
    if (trip.wind) lines.push(`Wind forecast: up to ${trip.wind.mph} mph ${trip.wind.dir}.`)
    else lines.push('Wind forecast: not available for this trip.')
  } else {
    lines.push('No launch window selected.')
  }
  if (sun) lines.push(`Sunrise ${fmtClock(sun.rise)} · Sunset ${fmtClock(sun.set)}`)
  if (wind?.mph != null && !trip?.wind) lines.push(`Wind now: ${wind.mph} mph ${wind.dir}`)
  const named = [sources.tide && `Tide: ${sources.tide.name} (${sources.tide.id})`, sources.current && `Current: ${sources.current.name} (${sources.current.id})`].filter(Boolean)
  if (named.length) lines.push(named.join(' · '))
  if (Number.isFinite(forecastAt)) lines.push(`NOAA predictions retrieved ${new Date(forecastAt).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} (${ageLabel(forecastAt, now)}).`)
  lines.push('', 'Wear a PFD, check the marine forecast and leave a float plan. Predictions are not navigation instructions.')
  return lines.join('\n')
}
