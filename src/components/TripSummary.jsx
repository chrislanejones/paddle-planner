import { useState } from 'react'
import { fmtClock, fmtDay } from '../lib/planner.js'
import { copyText, downloadText, shareText } from '../lib/share.js'
import { SlackBand, TripChips } from './Windows.jsx'
import { Copy, DownloadSimple, Play, ShareNetwork } from './icons.js'

// One trip time as the card's headline: big tabular digits, the AM/PM unit under them, and the date when the time
// falls on another day than the one being planned.
function BigTime({ label, time, day, kind }) {
  const text = fmtClock(time)
  const split = text.lastIndexOf(' ')
  const otherDay = fmtDay(time) !== fmtDay(day)
  return (
    <div className={`ts-col ts-${kind}`}>
      <dt>{label}</dt>
      <dd>
        <span className="ts-digits">{text.slice(0, split)}</span>
        <span className="ts-unit">{text.slice(split + 1)}{otherDay && <> · {new Date(time).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' })}</>}</span>
      </dd>
    </div>
  )
}

// The selected launch window as a field card: launch, turn and return big enough to read in glare, the slack band,
// the daylight and wind flags, and Start trip.
export default function TripSummary({ trip, day, nextDay, sun, duration, tidal, approx, windStatus, active, now, onStart }) {
  const ended = now > trip.back
  return (
    <section className="trip-sum" aria-labelledby="trip-sum-title">
      <div className="ts-head">
        <h3 id="trip-sum-title">Selected launch window</h3>
        <span className="ts-len">{duration} hours</span>
      </div>
      <dl className="ts-times">
        <BigTime label="Launch" time={trip.launch} day={day} kind="out" />
        <BigTime label="Turn" time={trip.turn} day={day} kind="turn" />
        <BigTime label="Return" time={trip.back} day={day} kind="back" />
      </dl>
      <SlackBand trip={trip} day={day} nextDay={nextDay} sun={sun} />
      <p className="ts-note">
        {tidal ? (approx ? 'Turn at slack, estimated from tide turns. It can run 30 to 90 minutes off.' : 'Turn at predicted slack water.') : 'Not tidal. Turn at the halfway point.'}
      </p>
      <div className="ts-cond">
        <TripChips trip={trip} sun={sun} tidal={tidal} approx={approx} windStatus={windStatus} slack={false} />
      </div>
      {ended ? (
        <p className="ts-ended" role="status">This window has ended. Pick a later one or another day.</p>
      ) : (
        <button type="button" className="primary ts-start" onClick={onStart}>
          <Play size={20} aria-hidden="true" />{active ? 'Replace the running trip with this one' : 'Start trip'}
        </button>
      )}
    </section>
  )
}

// Save trip summary: share sheet, copy, or a text file, for a float plan or for reading with no signal.
export function SaveSummary({ getText }) {
  const [message, setMessage] = useState('')
  const canShare = typeof navigator !== 'undefined' && Boolean(navigator.share)
  const run = async action => setMessage(await action())
  return (
    <div className="save-summary">
      <div className="save-row">
        {canShare && <button type="button" onClick={() => run(() => shareText(getText()))}><ShareNetwork size={18} aria-hidden="true" />Share</button>}
        <button type="button" onClick={() => run(async () => (await copyText(getText()) ? 'Trip summary copied.' : 'Copy failed. Use Download instead.'))}><Copy size={18} aria-hidden="true" />Copy</button>
        <button type="button" onClick={() => run(async () => { downloadText(getText()); return 'Saved paddle-trip.txt.' })}><DownloadSimple size={18} aria-hidden="true" />Download</button>
      </div>
      <p className="hint" role="status">{message}</p>
    </div>
  )
}
