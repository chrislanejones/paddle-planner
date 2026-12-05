import { useEffect, useMemo, useRef } from 'react'
import { useClock } from '../hooks/useClock.js'
import { fmtClock, fmtDay, lastHourSummary } from '../lib/planner.js'
import { ageLabel, currentAt, daylight, fmtCountdown, fmtSpan, tripPhase, windNow } from '../lib/tripState.js'
import { ArrowsIn, Clock, Gauge, MapTrifold, ShareNetwork, SignOut, SunHorizon, Waves, Wind } from './icons.js'

function Tile({ Icon, label, value, note, kind = '' }) {
  return (
    <div className={`ot-tile ${kind}`}>
      <p className="ot-tile-label"><Icon size={18} aria-hidden="true" />{label}</p>
      <p className="ot-tile-value">{value}</p>
      <p className="ot-tile-note">{note}</p>
    </div>
  )
}

function currentTile(trip, now) {
  if (!trip.tidal) return { value: 'River', note: 'Not tidal. Flow depends on the river level.' }
  const c = currentAt(trip, now)
  if (!c) return { value: 'No data', note: 'Saved predictions do not cover this time.' }
  const kind = c.kind[0].toUpperCase() + c.kind.slice(1)
  if (c.knots == null) return { value: kind, note: 'Estimated from tide turns, no speed' }
  return { value: `${c.knots.toFixed(1)} kn`, note: `${kind}${c.toward ? `, setting ${c.toward}` : ''} · NOAA prediction` }
}

// The countdown strip shown on every tab while a trip runs and the dashboard is closed.
export function TripBar({ trip, onOpen }) {
  const now = useClock(1000)
  const next = tripPhase(trip, now)
  return (
    <button type="button" className={`trip-bar ph-${next.phase}`} onClick={onOpen}>
      <Waves size={20} aria-hidden="true" />
      <span className="trip-bar-text">On the water · {next.label}</span>
      <span className="trip-bar-count">{next.phase === 'over' ? '+' : ''}{fmtCountdown(next.remaining)}</span>
    </button>
  )
}

// On the Water: the trip in one screen that reads at a glance. Every value comes from what was saved when the trip
// started (predictions, forecast) or from the device clock. Predicted and measured values are labeled as such.
// wake is the screen wake lock, held by App for the whole trip so it stays on while the map is open too.
export default function ActiveTrip({ trip, gauge, observed, keepAwake, wake, onKeepAwake, onMinimize, onOpenMap, onEnd, onShare }) {
  const now = useClock(1000)
  const titleRef = useRef(null)
  useEffect(() => {
    titleRef.current?.focus()
    const onKey = e => { if (e.key === 'Escape') onMinimize() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onMinimize])

  const next = tripPhase(trip, now)
  const current = currentTile(trip, now)
  const wind = windNow(trip, now)
  const light = daylight(trip.sun, now)
  const measured = useMemo(() => (observed?.data?.length ? lastHourSummary(observed.data, now) : null), [observed, now])
  const legs = [['Launch', trip.launch], ['Turn', trip.turn], ['Return', trip.back]]

  return (
    <div className="ot-overlay" role="dialog" aria-modal="true" aria-labelledby="ot-title">
      <div className="ot">
        <header className="ot-head">
          <Waves size={28} aria-hidden="true" />
          <div className="ot-head-text">
            <h2 id="ot-title" ref={titleRef} tabIndex={-1}>On the water</h2>
            <p>{trip.route.name} · {fmtDay(trip.day)}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onMinimize} aria-label="Back to the planner. The trip keeps running.">
            <ArrowsIn size={22} aria-hidden="true" />
          </button>
        </header>

        <section className={`ot-next ph-${next.phase}`} aria-label="Next planned event">
          <p className="ot-next-label">{next.phase === 'over' ? 'Planned return passed' : 'Next planned event'}</p>
          <p className="ot-event">{next.label}</p>
          <p className="ot-count" role="timer">{next.phase === 'over' ? '+' : ''}{fmtCountdown(next.remaining)}</p>
          <p className="ot-until">{next.phase === 'over' ? `Return was planned for ${fmtClock(trip.back)}` : `Until ${fmtClock(next.at)}`}</p>
          <div className="ot-progress" aria-hidden="true"><span style={{ width: `${Math.round(next.progress * 100)}%` }} /></div>
        </section>

        <ol className="ot-legs" aria-label="Trip times">
          {legs.map(([label, at]) => (
            <li key={label} className={now >= at ? 'done' : ''}>
              <span className="ot-leg-label">{label}</span>
              <span className="ot-leg-time">{fmtClock(at)}</span>
              <span className="ot-leg-in">{now >= at ? 'passed' : `in ${fmtCountdown(at - now)}`}</span>
            </li>
          ))}
        </ol>

        <div className="ot-grid">
          <Tile Icon={Waves} label="Predicted current" value={current.value} note={current.note} />
          <Tile Icon={Wind} label="Forecast wind" value={wind ? (wind.mph === 0 ? 'Calm' : `${wind.mph} mph`) : 'No forecast'}
            note={wind ? `${wind.dir}${wind.sky ? ` · ${wind.sky}` : ''}` : 'The saved NWS forecast has nothing for this hour.'} />
          <Tile Icon={Clock} label="Planned return" value={fmtClock(trip.back)} note="Eastern time" />
          <Tile Icon={SunHorizon} label="Sunset" value={trip.sun ? fmtClock(trip.sun.set) : 'Unknown'}
            note={!light ? 'Sun times unavailable' : light.kind === 'before' ? `Sunrise ${fmtClock(light.at)}`
              : light.kind === 'day' ? `${fmtSpan(light.left)} of daylight left` : 'The sun has set'}
            kind={light?.kind === 'after' ? 'warn' : ''} />
        </div>

        {gauge && (
          <div className="ot-measured">
            <p className="ot-tile-label"><Gauge size={18} aria-hidden="true" />Measured water level</p>
            {measured ? (
              <p>{measured.level.toFixed(1)} ft{measured.trend ? `, ${measured.trend}` : ''} at {gauge.name}, {measured.ageMin <= 1 ? 'just now' : `${measured.ageMin} min ago`}. Live gauge reading, not a prediction.</p>
            ) : (
              <p>No live reading from {gauge.name} right now. Gauge readings need a connection.</p>
            )}
          </div>
        )}

        <label className="ot-wake">
          <input type="checkbox" checked={keepAwake} onChange={e => onKeepAwake(e.target.checked)} disabled={!wake.supported} />
          <span>Keep screen on
            <small>{!wake.supported ? 'This browser cannot keep the screen on.'
              : wake.state === 'on' ? 'On until the trip ends, on every tab. Uses more battery.'
                : wake.state === 'error' ? 'The browser refused, often in battery saver.' : 'Off.'}</small>
          </span>
        </label>

        <button type="button" className="primary ot-map" onClick={onOpenMap}><MapTrifold size={20} aria-hidden="true" />Open route map</button>
        <div className="ot-actions">
          <button type="button" onClick={onShare}><ShareNetwork size={18} aria-hidden="true" />Save summary</button>
          <button type="button" onClick={onEnd}><SignOut size={18} aria-hidden="true" />End trip</button>
        </div>
        <p className="ot-foot">
          Predictions are not live navigation instructions.
          {Number.isFinite(trip.forecastAt) && ` NOAA predictions retrieved ${ageLabel(trip.forecastAt, now)}${trip.sources?.tide ? ` for ${trip.sources.tide.name}` : ''}.`}
          {Number.isFinite(trip.windFetchedAt) && ` Wind forecast retrieved ${ageLabel(trip.windFetchedAt, now)}.`}
        </p>
      </div>
    </div>
  )
}
