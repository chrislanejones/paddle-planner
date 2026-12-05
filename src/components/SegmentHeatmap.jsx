import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { HOUR, fmtClock } from '../lib/planner.js'
import { columnSummary, heatGrid, splitRoute } from '../lib/segments.js'

const GUTTER = 46 // room on the left for the distance labels
const AXIS = 22
const BAR = 6
const hourLabel = h => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`)
const kmLabel = d => `${d.toFixed(1)} km`

function useWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(600)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

// The route down the side, the day across the top. Each cell is one piece of the route in one hour: green where the
// current pushes the out leg along, hatched amber where it holds it back, stronger color for stronger current.
// It uses the one station's flood and ebb directions against each piece's heading, so a bend reads differently.
export default function SegmentHeatmap({ route, events, dirs, day, nextDay, window: trip, minutes, max, onMinutes }) {
  const [ref, W] = useWidth()
  const hatch = useId()
  const segments = useMemo(() => splitRoute(route.pts), [route])
  const grid = useMemo(() => heatGrid({ segments, events, dirs, day, nextDay }), [segments, events, dirs, day, nextDay])
  const usable = segments.length > 0 && grid.peak > 0

  const rowH = Math.max(5, Math.min(14, Math.floor(196 / Math.max(1, segments.length))))
  const plotH = rowH * segments.length
  const plotW = W - GUTTER
  const span = nextDay - day
  const x = t => GUTTER + (t - day) / span * plotW
  const colW = plotW / grid.hours.length
  const time = day + minutes * 60_000
  const column = Math.max(0, Math.min(grid.hours.length - 1, Math.floor((time - day) / HOUR)))
  const summary = usable ? columnSummary(grid.rows, column, segments) : null

  const scrub = e => {
    const rect = e.currentTarget.getBoundingClientRect()
    const fraction = (e.clientX - rect.left - GUTTER) / (rect.width - GUTTER)
    onMinutes(Math.max(0, Math.min(max, Math.round(fraction * span / 60_000 / 10) * 10)))
  }

  let sentence = null
  if (summary) {
    const where = c => `${kmLabel((c.s.from + c.s.to) / 2)} from launch`
    sentence = summary.fights === 0 && summary.helps === 0
      ? <>Near slack along the whole route.</>
      : summary.fights === 0
        ? <>The current <b>helps the out leg</b> on every piece. Strongest push: {summary.best.v.toFixed(1)} kn, {where(summary.best)}.</>
        : summary.helps === 0
          ? <>The current <b>fights the out leg</b> on every piece. Hardest: {Math.abs(summary.worst.v).toFixed(1)} kn against, {where(summary.worst)}.</>
          : <>The current helps the out leg on <b>{summary.helps} of {summary.pieces}</b> pieces and fights it on {summary.fights}. Hardest: {Math.abs(summary.worst.v).toFixed(1)} kn against, {where(summary.worst)}.</>
  }

  return (
    <div className="heat" ref={ref}>
      {!usable ? (
        <p className="empty">This needs a current station that reports which way the flood and ebb run. Pick one under Current source.</p>
      ) : (
        <>
          <svg className="heat-svg" width={W} height={plotH + BAR + AXIS} role="img"
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); scrub(e) }}
            onPointerMove={e => { if (e.buttons) scrub(e) }}
            aria-label={`Current along each ${Math.round((segments[0].to - segments[0].from) * 1000)} meter piece of the route, hour by hour. Launch is the top row, the turn is the bottom row. Drag to change the time.`}>
            <defs>
              <pattern id={hatch} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line className="h-hatch" x1="0" y1="0" x2="0" y2="5" />
              </pattern>
            </defs>
            <rect className="h-ground" x={GUTTER} y="0" width={plotW} height={plotH} />
            {grid.rows.map((row, r) => row.map((v, c) => {
              if (v == null || Math.abs(v) < 0.05) return null
              const strength = 0.2 + 0.8 * Math.abs(v) / grid.peak
              const box = { x: GUTTER + c * colW, y: r * rowH, width: colW + 0.5, height: rowH + 0.5 }
              return (
                <g key={`${r}:${c}`}>
                  <rect className={v > 0 ? 'h-help' : 'h-fight'} {...box} opacity={strength} />
                  {v < 0 && <rect {...box} fill={`url(#${CSS.escape(hatch)})`} opacity={Math.min(1, strength + 0.2)} />}
                </g>
              )
            }))}
            {grid.hours.map((t, c) => c % 3 === 0 && (
              <g key={t}>
                <line className="c-grid" x1={GUTTER + c * colW} x2={GUTTER + c * colW} y1="0" y2={plotH} />
                <text className="c-label" x={GUTTER + c * colW + 3} y={plotH + BAR + AXIS - 6}>{hourLabel(c % 24)}</text>
              </g>
            ))}
            <text className="c-label" x="0" y="11">Launch</text>
            <text className="c-label" x="0" y={Math.max(24, plotH - 2)}>{kmLabel(segments.at(-1).to)}</text>
            {trip && <>
              <rect className="c-out" x={x(trip.launch)} y={plotH} width={Math.max(0, x(trip.turn) - x(trip.launch))} height={BAR} />
              <rect className="c-back" x={x(trip.turn)} y={plotH} width={Math.max(0, x(trip.back) - x(trip.turn))} height={BAR} />
              <line className="c-slack-line" x1={x(trip.turn)} x2={x(trip.turn)} y1="0" y2={plotH + BAR} />
            </>}
            <rect className="h-column" x={GUTTER + column * colW} y="0" width={colW} height={plotH} />
            <line className="c-cursor" x1={x(time)} x2={x(time)} y1="0" y2={plotH + BAR} />
          </svg>
          <p className="heat-read" aria-live="polite"><span className="heat-when">{fmtClock(grid.hours[column])} hour.</span> {sentence}</p>
          <ul className="legend" aria-label="Route current legend">
            <li><i className="sw sw-help" />Helps the out leg</li>
            <li><i className="sw sw-fight" />Fights the out leg (hatched)</li>
            <li>Stronger color, stronger current</li>
          </ul>
          <p className="heat-note">Each row is about {Math.round((segments[0].to - segments[0].from) * 1000)} m of the route. On the way back the colors swap.
            It is one station's current set against each piece's heading, so treat a bend as a hint, not a measurement.</p>
        </>
      )}
    </div>
  )
}
