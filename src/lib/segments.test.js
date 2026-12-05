import test from 'node:test'
import assert from 'node:assert/strict'
import { HOUR, km, point } from './planner.js'
import { alongKnots, columnSummary, heatGrid, splitRoute } from './segments.js'

// One kilometer north, then one kilometer east: a route with a right-angle bend.
const NORTH = 1 / 111.195
const EAST = NORTH / Math.cos(30 * Math.PI / 180)
const BEND = [[30, -81], [30 + NORTH, -81], [30 + NORTH, -81 + EAST]]
const DIRS = { flood: 0, ebb: 180 } // flood sets north, ebb sets south

test('a route is cut into pieces of about 250 m that cover it end to end', () => {
  const segments = splitRoute(BEND)
  assert.equal(segments.length, 8)
  assert.deepEqual(segments[0].a, BEND[0])
  assert.ok(km(point(segments.at(-1).b), point(BEND.at(-1))) < 0.001)
  segments.forEach((s, i) => {
    assert.ok(Math.abs(s.to - s.from - 0.25) < 0.01, `piece ${i} is ${(s.to - s.from).toFixed(3)} km`)
    if (i) assert.deepEqual(s.a, segments[i - 1].b)
  })
})

test('pieces before and after a bend point different ways', () => {
  const segments = splitRoute(BEND)
  assert.ok(Math.abs(segments[0].heading) < 1 || Math.abs(segments[0].heading - 360) < 1)
  assert.ok(Math.abs(segments.at(-1).heading - 90) < 1)
})

test('a short route is one piece, and a broken route is none', () => {
  assert.equal(splitRoute([[30, -81], [30.0005, -81]]).length, 1)
  assert.deepEqual(splitRoute([[30, -81]]), [])
  assert.deepEqual(splitRoute([[30, -81], [30, -81]]), [])
  assert.deepEqual(splitRoute(null), [])
})

test('current along a piece: with it helps, against it fights, across it does neither', () => {
  assert.ok(Math.abs(alongKnots(1.2, DIRS, 0) - 1.2) < 1e-9)   // flood north, heading north
  assert.ok(Math.abs(alongKnots(-1.2, DIRS, 0) + 1.2) < 1e-9)  // ebb south, heading north
  assert.equal(alongKnots(1.2, DIRS, 90), 0)                   // flood north, heading east
  assert.ok(Math.abs(alongKnots(1, DIRS, 60) - 0.5) < 1e-9)
  assert.equal(alongKnots(0, DIRS, 0), 0)
})

test('no speed or no direction gives no answer, never a guess', () => {
  assert.equal(alongKnots(null, DIRS, 0), null)
  assert.equal(alongKnots(1, { flood: NaN, ebb: NaN }, 0), null)
  assert.equal(alongKnots(1, undefined, 0), null)
})

test('the grid has a row per piece and a column per hour, and the bend shows in it', () => {
  const day = Date.UTC(2026, 0, 10, 5), nextDay = day + 24 * HOUR
  const events = [{ t: day - HOUR, v: 1 }, { t: nextDay + HOUR, v: 1 }] // steady 1 kn flood all day
  const segments = splitRoute(BEND)
  const grid = heatGrid({ segments, events, dirs: DIRS, day, nextDay })
  assert.equal(grid.hours.length, 24)
  assert.equal(grid.rows.length, 8)
  assert.ok(grid.rows.every(row => row.length === 24))
  assert.ok(Math.abs(grid.rows[0][12] - 1) < 1e-6)       // northbound piece rides the flood
  assert.ok(Math.abs(grid.rows.at(-1)[12]) < 0.02)       // eastbound piece gets nothing from it
  assert.ok(Math.abs(grid.peak - 1) < 1e-6)
})

test('the grid follows the length of the day when the clocks change', () => {
  const day = Date.UTC(2026, 2, 8, 5)
  const events = [{ t: day - HOUR, v: 1 }, { t: day + 30 * HOUR, v: -1 }]
  const segments = splitRoute(BEND)
  assert.equal(heatGrid({ segments, events, dirs: DIRS, day, nextDay: day + 23 * HOUR }).hours.length, 23)
  assert.equal(heatGrid({ segments, events, dirs: DIRS, day, nextDay: day + 25 * HOUR }).hours.length, 25)
})

test('hours the predictions do not cover stay empty', () => {
  const day = Date.UTC(2026, 0, 10, 5), nextDay = day + 24 * HOUR
  const events = [{ t: day + 6 * HOUR, v: 1 }, { t: day + 12 * HOUR, v: -1 }]
  const grid = heatGrid({ segments: splitRoute(BEND), events, dirs: DIRS, day, nextDay })
  assert.equal(grid.rows[0][0], null)
  assert.notEqual(grid.rows[0][8], null)
  assert.equal(grid.rows[0][20], null)
})

test('a column reads out in words', () => {
  const segments = splitRoute(BEND)
  const rows = segments.map((s, i) => [i < 4 ? 0.8 : -0.3 - i / 100])
  const summary = columnSummary(rows, 0, segments)
  assert.equal(summary.pieces, 8)
  assert.equal(summary.helps, 4)
  assert.equal(summary.fights, 4)
  assert.equal(summary.worst.s, segments[7])
  assert.equal(columnSummary(segments.map(() => [null]), 0, segments), null)
})
