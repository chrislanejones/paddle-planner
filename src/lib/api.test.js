import test from 'node:test'
import assert from 'node:assert/strict'
import { loadPredictions, loadWind } from './api.js'
import { HOUR } from './planner.js'

function fakeStorage(initial = {}) {
  const data = { ...initial }
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = String(value) }, removeItem: key => { delete data[key] } },
  })
  return data
}
const DAYS = Array.from({ length: 8 }, (_, i) => Date.UTC(2026, 11, 5, 5) + i * 24 * HOUR)
const TIDE = { id: '8720218', name: 'Mayport', lat: 30.4, lng: -81.43 }
const offline = () => { globalThis.fetch = async () => { throw new TypeError('Failed to fetch') } }

test('predictions fall back to the saved copy, marked as saved, when NOAA cannot be reached', async () => {
  offline()
  const saved = {
    tides: [{ t: DAYS[0], v: 1, type: 'H' }], events: [{ t: DAYS[0], v: 0 }, { t: DAYS[2], v: 1 }], approx: true, warnings: [],
    dirs: { flood: null, ebb: null }, fetchedAt: DAYS[0] - 5 * HOUR, fromCache: false, sources: { tide: { id: TIDE.id, name: TIDE.name }, current: null },
  }
  fakeStorage({ pp_predictions_v1: JSON.stringify({ [`${TIDE.id}|none`]: saved }) })
  const data = await loadPredictions({ tideStation: TIDE, station: null, days: DAYS })
  assert.equal(data.fromCache, true)
  assert.equal(data.fetchedAt, saved.fetchedAt)
  assert.deepEqual(data.events, saved.events)
  assert.match(data.offlineReason, /Could not reach/)
})

test('with nothing saved, predictions fail with the network error instead of inventing data', async () => {
  offline()
  fakeStorage()
  await assert.rejects(loadPredictions({ tideStation: { ...TIDE, id: '9999999' }, station: null, days: DAYS }), /Could not reach/)
})

test('a saved copy that ends before the planned day is not used', async () => {
  offline()
  const old = { tides: [], events: [{ t: DAYS[0] - 3 * 24 * HOUR, v: 0 }, { t: DAYS[0] - 2 * 24 * HOUR, v: 1 }], fetchedAt: 1 }
  fakeStorage({ pp_predictions_v1: JSON.stringify({ [`8720000|none`]: old }) })
  await assert.rejects(loadPredictions({ tideStation: { ...TIDE, id: '8720000' }, station: null, days: DAYS }))
})

test('wind uses a stale saved forecast only when offline, and says so', async () => {
  offline()
  const at = Date.now() - 5 * HOUR
  fakeStorage({ 'pp_wind_v2_30.40,-81.43': JSON.stringify({ t: at, w: [{ t: 1, end: 2, mph: 0, dir: 'N' }] }) })
  const result = await loadWind({ lat: 30.4, lng: -81.43 })
  assert.deepEqual(result, { wind: [{ t: 1, end: 2, mph: 0, dir: 'N' }], at, fromCache: true })
  fakeStorage({ 'pp_wind_v2_30.40,-81.43': JSON.stringify({ t: Date.now() - 3 * 24 * HOUR, w: [] }) })
  await assert.rejects(loadWind({ lat: 30.4, lng: -81.43 }))
})
