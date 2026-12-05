import test from 'node:test'
import assert from 'node:assert/strict'
import { HOUR } from './planner.js'
import {
  TRIP_GRACE, ageLabel, compass, currentAt, daylight, fmtCountdown, fmtSpan, restorePlan, restoreTrip, tripPhase, tripSnapshot,
  tripSummaryText, windNow,
} from './tripState.js'

const DAYS = Array.from({ length: 8 }, (_, i) => Date.UTC(2026, 11, 5, 5) + i * 24 * HOUR)
const ROUTE_IDS = ['guana', 'amelia', 'custom']
const T0 = Date.UTC(2026, 11, 5, 14) // 9:00 AM Eastern
const TRIP = { launch: T0, turn: T0 + 1.5 * HOUR, back: T0 + 3 * HOUR }

test('restorePlan returns defaults for nothing or garbage', () => {
  for (const saved of [null, undefined, 'x', 42, []]) {
    assert.deepEqual(restorePlan(saved, { days: DAYS, routeIds: ROUTE_IDS }), { day: DAYS[0], duration: 3, routeId: null, turn: null, tab: 'plan' })
  }
})

test('restorePlan keeps a valid saved plan', () => {
  const saved = { day: DAYS[2], duration: 4, routeId: 'amelia', turn: T0, tab: 'map' }
  assert.deepEqual(restorePlan(saved, { days: DAYS, routeIds: ROUTE_IDS }), saved)
})

test('restorePlan drops a past day and the turn that went with it', () => {
  const plan = restorePlan({ day: DAYS[0] - 24 * HOUR, duration: 2, routeId: 'guana', turn: T0 }, { days: DAYS, routeIds: ROUTE_IDS })
  assert.equal(plan.day, DAYS[0])
  assert.equal(plan.turn, null)
  assert.equal(plan.duration, 2)
  assert.equal(plan.routeId, 'guana')
})

test('restorePlan rejects the eighth day, unknown routes, durations and tabs', () => {
  const plan = restorePlan({ day: DAYS[7], duration: 7, routeId: 'gone', tab: 'settings' }, { days: DAYS, routeIds: ROUTE_IDS })
  assert.deepEqual(plan, { day: DAYS[0], duration: 3, routeId: null, turn: null, tab: 'plan' })
})

const EVENTS = [
  { t: T0 - 13 * HOUR, v: 1 }, { t: T0 - 2 * HOUR, v: -1.2 }, { t: T0 + 1.5 * HOUR, v: 0 }, { t: T0 + 4 * HOUR, v: 1.4 }, { t: T0 + 20 * HOUR, v: -1 },
]
const snap = (extra = {}) => tripSnapshot({
  route: { id: 'guana', name: 'Guana River', pts: [[1, 2], [3, 4]] }, trip: TRIP, day: DAYS[0], duration: 3, tidal: true, approx: false,
  events: EVENTS, dirs: { flood: 200, ebb: 20 }, wind: [{ t: T0 - 5 * HOUR, end: T0 - 4 * HOUR, mph: 9, dir: 'N' }, { t: T0, end: T0 + HOUR, mph: 7, dir: 'NE' }],
  sun: { rise: T0 - 2 * HOUR, set: T0 + 8 * HOUR }, sources: { tide: { id: '8720218', name: 'Mayport' } }, forecastAt: T0 - HOUR, now: T0 - 30 * 60_000, ...extra,
})

test('tripSnapshot keeps only the data around the trip and never the preset geometry', () => {
  const s = snap()
  assert.equal(s.v, 1)
  assert.deepEqual(s.route, { id: 'guana', name: 'Guana River' })
  assert.deepEqual(s.events.map(e => e.v), [-1.2, 0, 1.4])
  assert.deepEqual(s.wind.map(w => w.mph), [7])
  assert.equal(s.startedAt, T0 - 30 * 60_000)
  assert.equal(s.forecastAt, T0 - HOUR)
})

test('tripSnapshot keeps a drawn route, so the trip survives deleting it', () => {
  const s = snap({ route: { id: 'custom', name: 'My route', pts: [[1, 2], [3, 4]] } })
  assert.deepEqual(s.route.pts, [[1, 2], [3, 4]])
})

test('restoreTrip round-trips through JSON and expires after the grace period', () => {
  const saved = JSON.parse(JSON.stringify(snap()))
  const back = restoreTrip(saved, T0)
  assert.equal(back.turn, TRIP.turn)
  assert.equal(back.events.length, 3)
  assert.equal(restoreTrip(saved, TRIP.back + TRIP_GRACE - 1)?.back, TRIP.back)
  assert.equal(restoreTrip(saved, TRIP.back + TRIP_GRACE + 1), null)
})

test('restoreTrip rejects malformed trips', () => {
  const good = JSON.parse(JSON.stringify(snap()))
  for (const bad of [null, {}, { ...good, v: 2 }, { ...good, turn: 'x' }, { ...good, turn: good.back + 1 }, { ...good, route: null }]) {
    assert.equal(restoreTrip(bad, T0), null)
  }
  const thin = restoreTrip({ ...good, events: 'nope', wind: [{ t: 'x' }], sun: { rise: 1 } }, T0)
  assert.deepEqual(thin.events, [])
  assert.deepEqual(thin.wind, [])
  assert.equal(thin.sun, null)
})

test('tripPhase walks launch, turn, return and past return', () => {
  const trip = { ...TRIP, tidal: true, startedAt: T0 - HOUR }
  const before = tripPhase(trip, T0 - 30 * 60_000)
  assert.equal(before.phase, 'before')
  assert.equal(before.label, 'Launch')
  assert.equal(before.remaining, 30 * 60_000)
  assert.equal(before.progress, 0.5)
  const out = tripPhase(trip, T0 + 45 * 60_000)
  assert.deepEqual([out.phase, out.label, out.at, out.progress], ['out', 'Turnaround at slack', TRIP.turn, 0.5])
  assert.equal(tripPhase({ ...trip, tidal: false }, T0 + 60_000).label, 'Turnaround')
  const back = tripPhase(trip, TRIP.turn)
  assert.deepEqual([back.phase, back.at, back.progress], ['back', TRIP.back, 0])
  const over = tripPhase(trip, TRIP.back + 10 * 60_000)
  assert.deepEqual([over.phase, over.remaining, over.progress], ['over', -10 * 60_000, 1])
})

test('fmtCountdown rounds time left up, time past down, and shows days', () => {
  assert.equal(fmtCountdown(42 * 60_000 + 18_000), '00:42:18')
  assert.equal(fmtCountdown(500), '00:00:01')
  assert.equal(fmtCountdown(0), '00:00:00')
  assert.equal(fmtCountdown(-61_500), '00:01:01')
  assert.equal(fmtCountdown(26 * HOUR + 5_000), '1 d 02:00:05')
})

test('fmtSpan and ageLabel speak plainly', () => {
  assert.equal(fmtSpan(30_000), 'under 1 min')
  assert.equal(fmtSpan(45 * 60_000), '45 min')
  assert.equal(fmtSpan(2 * HOUR), '2 h')
  assert.equal(fmtSpan(2 * HOUR + 15 * 60_000), '2 h 15 min')
  assert.equal(fmtSpan(-5), 'under 1 min')
  assert.equal(ageLabel(T0, T0 + 60_000), 'just now')
  assert.equal(ageLabel(T0, T0 + 12 * 60_000), '12 min ago')
  assert.equal(ageLabel(T0, T0 + 3 * HOUR), '3 h ago')
  assert.equal(ageLabel(T0, T0 + 50 * HOUR), '2 days ago')
  assert.equal(ageLabel(null, T0), 'age unknown')
})

test('compass names the nearest of 16 points', () => {
  assert.equal(compass(0), 'N')
  assert.equal(compass(44), 'NE')
  assert.equal(compass(350), 'N')
  assert.equal(compass(-90), 'W')
  assert.equal(compass(NaN), null)
  assert.equal(compass(null), null)
})

test('currentAt reads speed and direction from predictions, and no speed from tide estimates', () => {
  const s = restoreTrip(JSON.parse(JSON.stringify(snap())), T0)
  const now = currentAt(s, T0)
  assert.equal(now.kind, 'ebb')
  assert.ok(now.knots > 0.2 && now.knots < 1.2)
  assert.equal(now.toward, 'NNE')
  assert.equal(currentAt(s, TRIP.turn).kind, 'slack')
  assert.equal(currentAt({ ...s, events: [] }, T0), null)
  const estimate = currentAt({ ...s, approx: true }, T0)
  assert.equal(estimate.knots, null)
  assert.ok(estimate.share > 0)
})

test('windNow is null outside the forecast, never a made-up calm', () => {
  const s = snap()
  assert.equal(windNow(s, T0 + 30 * 60_000).mph, 7)
  assert.equal(windNow(s, T0 + 2 * HOUR), null)
})

test('daylight says before sunrise, time left, or after sunset', () => {
  const sun = { rise: T0 - 2 * HOUR, set: T0 + 8 * HOUR }
  assert.deepEqual(daylight(sun, T0 - 3 * HOUR), { kind: 'before', at: sun.rise })
  assert.deepEqual(daylight(sun, T0), { kind: 'day', left: 8 * HOUR })
  assert.deepEqual(daylight(sun, T0 + 9 * HOUR), { kind: 'after' })
  assert.equal(daylight(null, T0), null)
})

test('tripSummaryText says what is known and admits what is not', () => {
  const text = tripSummaryText({
    route: { name: 'Guana River' }, day: DAYS[0], duration: 3, trip: { ...TRIP, wind: null }, tidal: true, approx: true,
    sun: { rise: T0 - 2 * HOUR, set: T0 + 8 * HOUR }, sources: { tide: { id: '8720218', name: 'Mayport' } }, forecastAt: T0 - 3 * HOUR, now: T0,
  })
  assert.match(text, /^Paddle plan: Guana River/)
  assert.match(text, /Launch 9:00 AM · Turn 10:30 AM · Return 12:00 PM/)
  assert.match(text, /estimated from tide turns/)
  assert.match(text, /Wind forecast: not available/)
  assert.match(text, /Tide: Mayport \(8720218\)/)
  assert.match(text, /\(3 h ago\)/)
  assert.doesNotMatch(text, /undefined|NaN/)
})
