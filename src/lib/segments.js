import { HOUR, bearing, km, point, valueAt } from './planner.js'

// Cuts a route into pieces of about `meters` each, so a bend gets its own piece. Each piece knows which way the
// out leg points along it (`heading`, degrees from north) and how far along the route it starts and ends.
export function splitRoute(pts, meters = 250) {
  if (!pts || pts.length < 2) return []
  const legs = pts.slice(1).map((p, i) => km(point(pts[i]), point(p)))
  const total = legs.reduce((a, b) => a + b, 0)
  if (!(total > 0)) return []
  const count = Math.max(1, Math.round(total * 1000 / meters))
  const at = distance => {
    let left = distance
    for (let i = 0; i < legs.length; i++) {
      if (left <= legs[i] || i === legs.length - 1) {
        const t = legs[i] ? Math.min(1, left / legs[i]) : 0
        return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]
      }
      left -= legs[i]
    }
    return pts.at(-1)
  }
  return Array.from({ length: count }, (_, i) => {
    const from = total * i / count, to = total * (i + 1) / count
    const a = at(from), b = at(to)
    return { a, b, from, to, heading: bearing(a, b) }
  })
}

// How much of the current runs along a piece, in knots. Positive pushes the out leg along, negative holds it back.
// `v` is the station's speed (flood positive, ebb negative); `dirs` holds the compass directions flood and ebb set.
export function alongKnots(v, dirs, heading) {
  if (v == null || !Number.isFinite(v)) return null
  const set = v >= 0 ? dirs?.flood : dirs?.ebb
  if (!Number.isFinite(set)) return null
  const along = Math.abs(v) * Math.cos((set - heading) * Math.PI / 180)
  return Math.abs(along) < 1e-9 ? 0 : along
}

// One row per piece of the route, one column per hour of the day. Each cell is the current along that piece at the
// middle of that hour. A day is 23 or 25 hours long when the clocks change, so the columns come from the day itself.
export function heatGrid({ segments, events, dirs, day, nextDay }) {
  const hours = []
  for (let t = day; t < nextDay; t += HOUR) hours.push(t)
  const speeds = hours.map(t => valueAt(events, Math.min(t + HOUR / 2, nextDay)))
  const rows = segments.map(s => speeds.map(v => alongKnots(v, dirs, s.heading)))
  const peak = Math.max(0, ...rows.flat().filter(v => v != null).map(Math.abs))
  return { hours, rows, peak }
}

// What one column says in words, so the picture is never the only way to read it.
export function columnSummary(rows, column, segments) {
  const cells = rows.map((row, i) => ({ v: row[column], s: segments[i] })).filter(c => c.v != null)
  if (!cells.length) return null
  const helps = cells.filter(c => c.v > 0.05).length
  const fights = cells.filter(c => c.v < -0.05).length
  const worst = cells.reduce((a, b) => (b.v < a.v ? b : a))
  const best = cells.reduce((a, b) => (b.v > a.v ? b : a))
  return { pieces: cells.length, helps, fights, slack: cells.length - helps - fights, worst, best }
}
