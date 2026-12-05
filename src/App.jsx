import { useCallback, useEffect, useMemo, useState } from 'react'
import MapView from './components/MapView.jsx'
import Chart from './components/Chart.jsx'
import Readout from './components/Readout.jsx'
import Windows from './components/Windows.jsx'
import LastHour from './components/LastHour.jsx'
import ChipGroup from './components/ChipGroup.jsx'
import CountyPicker from './components/CountyPicker.jsx'
import MapSettings from './components/MapSettings.jsx'
import ThemeToggle from './components/ThemeToggle.jsx'
import MobileNav from './components/MobileNav.jsx'
import MobileRoutePicker, { RouteCard } from './components/MobileRoutePicker.jsx'
import TripSummary, { SaveSummary } from './components/TripSummary.jsx'
import ActiveTrip, { TripBar } from './components/ActiveTrip.jsx'
import OfflineStatus from './components/OfflineStatus.jsx'
import {
  ArrowCounterClockwise, CaretDown, Check, CheckCircle, CloudSlash, Info, PencilSimple, Play, Scribble, TrashSimple, Warning, WarningOctagon, Waves, X,
} from './components/icons.js'
import { loadCurrentStations } from './lib/api.js'
import { outlineOf, ringsBounds, sectionOf } from './lib/counties.js'
import { GAUGES, PRESETS, TIDE_STATIONS } from './lib/routes.js'
import { favoriteIds, pushRecent, recentIds, savedRoute, storage, toggleFavorite } from './lib/storage.js'
import {
  computeWindows, fmtClock, fmtDay, fmtDayChip, forecastDays, freshWindows, isTidal, nearbyStations, nearestBy, nearestGauge, outTowardInlet, routeMid, stationKey, sunTimes, valueAt,
} from './lib/planner.js'
import { DURATIONS, PLAN_KEY, TRIP_KEY, ageLabel, restorePlan, restoreTrip, tripSnapshot, tripSummaryText } from './lib/tripState.js'
import { shareText } from './lib/share.js'
import { useForecast, useObserved, useWind } from './hooks/useForecast.js'
import { useClock } from './hooks/useClock.js'
import { useMediaQuery } from './hooks/useMediaQuery.js'
import { useOnline } from './hooks/useOnline.js'
import { useWakeLock } from './hooks/useWakeLock.js'

const ROUTES = PRESETS.map(r => ({ ...r, section: sectionOf(r) }))
const BEST = ROUTES.filter(r => r.best)
const BEST_SCOPE = { kind: 'best' }
const inCounty = name => ROUTES.filter(r => r.county === name)
const inSection = (county, section) => ROUTES.filter(r => r.county === county && r.section === section)
const TEN_MINUTES = 600_000
const NO_EVENTS = []
const NO_STATION = 'none'
const ENV_ARCGIS_KEY = import.meta.env.VITE_ARCGIS_API_KEY || ''
const resolveArcgisKey = () => String(storage.get('pp_arcgis_key') || ENV_ARCGIS_KEY).trim()
// Same breakpoint as the stacked layout in styles.css: below it the planner becomes the four-tab phone app.
const MOBILE_QUERY = '(max-width: 61.99rem)'
const TAB_TITLES = { plan: 'Paddle Planner', map: 'Route map', tides: 'Tides and wind', more: 'More' }
const VERSION = 'v0.2.0 · Mobile Field Edition'

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const scopeOf = route => (route.id === 'custom' ? { kind: 'yours' } : route.best ? BEST_SCOPE : { kind: 'county', county: route.county })

// Everything a refresh would otherwise lose: the day, trip length, route, picked window and tab.
function initialPlan() {
  const custom = savedRoute()
  const plan = restorePlan(storage.get(PLAN_KEY), { days: forecastDays(), routeIds: [...ROUTES.map(r => r.id), ...(custom ? ['custom'] : [])] })
  const routeId = plan.routeId ?? BEST[0].id
  const route = routeId === 'custom' ? custom : ROUTES.find(r => r.id === routeId)
  return { ...plan, routeId, custom, scope: scopeOf(route) }
}

export default function App() {
  const [init] = useState(initialPlan)
  const isMobile = useMediaQuery(MOBILE_QUERY)
  const online = useOnline()
  // The clock ticks, so "now" on the chart moves and the planner rolls over to a new day at Eastern midnight.
  const now = useClock(30_000)
  const today = fmtDay(now)
  const days = useMemo(() => forecastDays(), [today]) // eslint-disable-line react-hooks/exhaustive-deps -- rebuilt when the Eastern date changes
  const [pickedDay, setPickedDay] = useState(init.day)
  const dayIdx = Math.max(0, days.indexOf(pickedDay))
  const [duration, setDuration] = useState(init.duration)
  const [customRoute, setCustomRoute] = useState(init.custom)
  const [routeId, setRouteId] = useState(init.routeId)
  const [scope, setScope] = useState(init.scope) // which routes the desktop picker lists: best of, a county, a section, or yours
  const [stations, setStations] = useState([])
  const [stationChoice, setStationChoice] = useState(null) // null = nearest within 15 km
  const [drawing, setDrawing] = useState(false)
  const [cleared, setCleared] = useState(false) // true = no route on the map
  const [regionFocus, setRegionFocus] = useState({ key: 0, pts: [] }) // choosing a region moves the map to it
  // Each tap is a stroke of one point; a freehand trace is one stroke of many. Undo takes back a whole stroke.
  const [strokes, setStrokes] = useState([])
  const drawPoints = useMemo(() => strokes.flat(), [strokes])
  const [freehand, setFreehand] = useState(() => storage.get('pp_freehand') === true)
  const toggleFreehand = () => { storage.set('pp_freehand', !freehand); setFreehand(!freehand) }
  const [pickedTurn, setPickedTurn] = useState(init.turn) // null = first daylight window; a turn time survives a reload
  const [manualMinutes, setManualMinutes] = useState(null) // null = follow the selected window
  const [revision, setRevision] = useState(0)
  const [arcgisKey, setArcgisKey] = useState(resolveArcgisKey)
  const [tab, setTab] = useState(init.tab)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [favorites, setFavorites] = useState(favoriteIds)
  const [recents, setRecents] = useState(recentIds)
  const [activeTrip, setActiveTrip] = useState(() => restoreTrip(storage.get(TRIP_KEY)))
  const [tripOpen, setTripOpen] = useState(() => Boolean(activeTrip))
  const [keepAwake, setKeepAwake] = useState(() => storage.get('pp_keep_awake') === true)
  const wake = useWakeLock(keepAwake && Boolean(activeTrip))

  useEffect(() => {
    const controller = new AbortController()
    loadCurrentStations(controller.signal)
      .then(list => { if (!controller.signal.aborted) setStations(list) })
      .catch(() => {}) // without stations the planner falls back to tide-based estimates
    return () => controller.abort()
  }, [])

  const routes = useMemo(() => (customRoute ? [...ROUTES, customRoute] : ROUTES), [customRoute])
  const route = routes.find(r => r.id === routeId) ?? BEST[0]
  const tidal = isTidal(route)
  const mid = useMemo(() => routeMid(route.pts), [route])
  const tideStation = useMemo(() => (tidal ? nearestBy(TIDE_STATIONS, mid)[0] : null), [tidal, mid])
  const stationOptions = useMemo(() => (tidal ? nearbyStations(stations, route) : []), [tidal, stations, route])
  const station = useMemo(() => {
    if (stationChoice === NO_STATION) return null
    if (stationChoice) return stationOptions.find(s => stationKey(s) === stationChoice) ?? null
    return stationOptions[0]?.d < 15 ? stationOptions[0] : null
  }, [stationChoice, stationOptions])

  const forecast = useForecast(tideStation, station, days, revision)
  const wind = useWind(mid, revision)
  const gauge = useMemo(() => (tidal ? nearestGauge(GAUGES, mid) : null), [tidal, mid])
  const observed = useObserved(gauge, revision)
  const events = forecast.data?.events ?? NO_EVENTS
  const tides = forecast.data?.tides ?? NO_EVENTS
  const approx = forecast.data?.approx ?? true

  const day = days[dayIdx]
  const nextDay = days[dayIdx + 1]
  const sun = useMemo(() => sunTimes(day, mid.lat, mid.lng), [day, mid])
  const windows = useMemo(() => {
    if (!tidal) return freshWindows({ wind: wind.data, route, day, nextDay, duration })
    return forecast.data ? computeWindows({ events, wind: wind.data, route, day, nextDay, duration }) : []
  }, [tidal, forecast.data, events, wind.data, route, day, nextDay, duration])
  const pickedIdx = pickedTurn == null ? -1 : windows.findIndex(w => w.turn === pickedTurn)
  // With no pick, the first daylight window that hasn't ended, then any that hasn't, then the first daylight one.
  // (Which window is shown first only; the scoring in planner.js is untouched.)
  const firstOf = test => windows.findIndex(test)
  const autoIdx = [w => w.daylight && w.back > now, w => w.back > now, w => w.daylight].map(firstOf).find(i => i >= 0) ?? 0
  const selected = pickedIdx >= 0 ? pickedIdx : autoIdx
  const trip = windows[selected]

  const maxMinutes = Math.round((nextDay - day) / 60_000) - 10
  const autoMinutes = trip
    ? Math.round((trip.launch - day) / TEN_MINUTES) * 10
    : dayIdx === 0 ? Math.floor((now - day) / TEN_MINUTES) * 10 : 480
  const minutes = clamp(manualMinutes ?? autoMinutes, 0, maxMinutes)
  const time = day + minutes * 60_000

  // Keep the plan through a refresh or a closed tab.
  useEffect(() => {
    storage.set(PLAN_KEY, { day, duration, routeId: cleared ? null : routeId, turn: pickedTurn, tab })
  }, [day, duration, routeId, cleared, pickedTurn, tab])
  useEffect(() => {
    if (!cleared) setRecents(pushRecent(routeId))
  }, [routeId, cleared])

  const { toward, inlet } = useMemo(() => outTowardInlet(route.pts, route.inlet), [route])
  const stationMarker = useMemo(() => {
    if (cleared) return null
    const v = valueAt(events, time)
    const target = approx ? tideStation : station
    if (!forecast.data || !target || v == null) return null
    const slack = Math.abs(v) < 0.15
    return {
      lat: target.lat, lng: target.lng, name: target.name,
      label: approx ? (slack ? 'slack' : v > 0 ? 'flood' : 'ebb') : `${Math.abs(v).toFixed(1)} kn ${v >= 0 ? 'flood' : 'ebb'}`,
      dir: approx ? NaN : v >= 0 ? forecast.data.dirs.flood : forecast.data.dirs.ebb,
    }
  }, [cleared, forecast.data, events, time, approx, tideStation, station])

  const scopeRoutes = useMemo(() => {
    if (scope.kind === 'county') return inCounty(scope.county)
    if (scope.kind === 'section') return inSection(scope.county, scope.section)
    if (scope.kind === 'yours') return customRoute ? [customRoute] : []
    return BEST
  }, [scope, customRoute])
  const scopeLabel = scope.kind === 'county' ? `${scope.county} County`
    : scope.kind === 'section' ? `${scope.county} · ${scope.section}`
      : scope.kind === 'yours' ? 'Your route' : 'Top Rated Areas'

  const resetPicks = () => { setPickedTurn(null); setManualMinutes(null) }
  const chooseRoute = value => {
    setDrawing(false)
    setCleared(false)
    setRouteId(value)
    setStationChoice(null)
    resetPicks()
  }
  // Each pick narrows the route list, selects its first route and moves the map to what it covers.
  const enterScope = (next, list, pts, maxZoom) => {
    setScope(next)
    chooseRoute(list[0].id)
    setRegionFocus(f => ({ key: f.key + 1, pts, maxZoom }))
  }
  const chooseBest = () => enterScope(BEST_SCOPE, BEST, BEST.flatMap(r => r.pts), 10)
  const chooseCounty = name => {
    const b = ringsBounds(outlineOf(name))
    enterScope({ kind: 'county', county: name }, inCounty(name), [[b.south, b.west], [b.north, b.east]], 12)
  }
  const chooseSection = section => {
    if (!section) { chooseCounty(scope.county); return }
    const list = inSection(scope.county, section)
    enterScope({ kind: 'section', county: scope.county, section }, list, list.flatMap(r => r.pts), 13)
  }
  const chooseYours = () => { setScope({ kind: 'yours' }); chooseRoute('custom') }
  // The phone picker selects one route directly; the desktop list follows it to that route's county.
  const pickRoute = id => {
    const next = routes.find(r => r.id === id)
    if (!next) return
    setScope(scopeOf(next))
    chooseRoute(id)
    setPickerOpen(false)
  }
  const startDrawing = () => { setStrokes([]); setDrawing(true) }
  const drawOnMap = () => { setPickerOpen(false); setTab('map'); startDrawing() }
  const finishDrawing = () => {
    if (drawPoints.length < 2) return
    const drawn = { id: 'custom', name: 'My route', pts: drawPoints }
    storage.set('pp_custom_route', drawn)
    setCustomRoute(drawn)
    setCleared(false)
    setScope({ kind: 'yours' })
    setRouteId('custom')
    setStationChoice(null)
    setDrawing(false)
    resetPicks()
  }

  // Clears whatever route is on the map. A drawn route is also deleted from this browser; a preset just hides.
  const clearRoute = () => {
    if (routeId === 'custom') {
      storage.remove('pp_custom_route')
      setCustomRoute(null)
      setRouteId(BEST[0].id)
      setScope(BEST_SCOPE)
    }
    setStationChoice(null)
    setCleared(true)
    resetPicks()
  }

  const chooseDay = i => { setPickedDay(days[i]); resetPicks() }
  const chooseDuration = h => { setDuration(h); resetPicks() }
  const chooseWindow = i => { setPickedTurn(windows[i]?.turn ?? null); setManualMinutes(null) }

  // ---------- On the Water ----------
  const sources = forecast.data?.sources ?? (tideStation ? { tide: { id: tideStation.id, name: tideStation.name }, current: null } : {})
  const startTrip = () => {
    if (!trip || cleared || Date.now() > trip.back) return
    const snap = tripSnapshot({
      route, trip, day, duration, tidal, approx, events, dirs: forecast.data?.dirs ?? null, wind: wind.data, sun,
      sources, forecastAt: forecast.data?.fetchedAt ?? null, windAt: wind.at,
    })
    storage.set(TRIP_KEY, snap)
    setActiveTrip(snap)
    setTripOpen(true)
  }
  const endTrip = () => { storage.remove(TRIP_KEY); setActiveTrip(null); setTripOpen(false) }
  const minimizeTrip = useCallback(() => setTripOpen(false), [])
  const chooseKeepAwake = on => { storage.set('pp_keep_awake', on); setKeepAwake(on) }
  // Opens the map on the trip itself: its route, day and window, even if the planner had moved on to another.
  const openTripMap = () => {
    setTripOpen(false)
    const id = activeTrip.route.id
    if (id === 'custom' && !customRoute && activeTrip.route.pts) {
      const drawn = { id: 'custom', name: activeTrip.route.name, pts: activeTrip.route.pts }
      storage.set('pp_custom_route', drawn)
      setCustomRoute(drawn)
    }
    if (id !== routeId || cleared) {
      setScope(id === 'custom' ? { kind: 'yours' } : scopeOf(ROUTES.find(r => r.id === id) ?? BEST[0]))
      chooseRoute(id)
    }
    setPickedDay(activeTrip.day)
    setDuration(activeTrip.duration)
    setPickedTurn(activeTrip.turn)
    setManualMinutes(null)
    setTab('map')
  }
  const tripGauge = activeTrip && activeTrip.route.id === routeId && !cleared ? gauge : null

  const summaryText = () => tripSummaryText({
    route, day, duration, trip: cleared ? null : trip, tidal, approx, sun, sources, forecastAt: forecast.data?.fetchedAt, now: Date.now(),
  })
  const activeSummaryText = () => {
    const t = activeTrip
    const winds = t.wind.filter(w => w.end > t.launch && w.t < t.back)
    return tripSummaryText({
      route: t.route, day: t.day, duration: t.duration, tidal: t.tidal, approx: t.approx, sun: t.sun, sources: t.sources, forecastAt: t.forecastAt,
      trip: { launch: t.launch, turn: t.turn, back: t.back, wind: winds.length ? winds.reduce((a, b) => (a.mph > b.mph ? a : b)) : null },
    })
  }

  // ---------- shared pieces, placed by either layout ----------
  const loadingForecast = tidal && (forecast.status === 'loading' || forecast.status === 'idle')
  const retry = <button type="button" onClick={() => setRevision(r => r + 1)}><ArrowCounterClockwise size={16} aria-hidden="true" />Retry</button>
  const sourceText = data => `${data.sources?.tide ? `${data.sources.tide.name} (${data.sources.tide.id})` : 'saved stations'}${data.sources?.current ? ` and ${data.sources.current.name} (${data.sources.current.id})` : ''}`

  // Status uses an icon plus a tinted field (never a colored side stripe), so state never relies on color alone.
  let status
  let statusOk = false
  if (drawing) {
    status = <div className="status info" role="status"><Info size={20} aria-hidden="true" /><p>{freehand
      ? 'Drag along the water to trace your route, starting at the launch. Taps still add single points. Turn Freehand off to move the map.'
      : 'Tap the map to place the launch, then each bend. The last tap is the turn.'}</p></div>
  } else if (!tidal) {
    status = <div className="status info" role="status"><Info size={20} aria-hidden="true" /><p>Not tidal water. Times below are daylight trips, picked with the wind in mind. Check the river level before you go.</p></div>
  } else if (loadingForecast) {
    status = <div className="status info" role="status"><Info size={20} aria-hidden="true" /><p>Loading NOAA tide and current predictions…</p></div>
  } else if (forecast.status === 'error') {
    status = (
      <div className="status error" role="alert">
        <WarningOctagon size={20} aria-hidden="true" />
        <p><b>Predictions didn't load.</b> {forecast.error}{!online && ' No predictions for this route were saved on this device yet.'}</p>
        {retry}
      </div>
    )
  } else if (forecast.data.fromCache) {
    status = (
      <div className="status warn" role="status">
        <CloudSlash size={20} aria-hidden="true" />
        <div>
          <p><b>Saved predictions, {ageLabel(forecast.data.fetchedAt, now)}.</b> NOAA could not be reached, so these are the last ones this device retrieved for {sourceText(forecast.data)}. Tide predictions don't change, but check again when you have signal.</p>
          {forecast.data.warnings.map(w => <p key={w}>{w}</p>)}
        </div>
        {retry}
      </div>
    )
  } else if (forecast.data.warnings.length) {
    status = <div className="status warn" role="status"><Warning size={20} aria-hidden="true" /><div>{forecast.data.warnings.map(w => <p key={w}>{w}</p>)}</div></div>
  } else {
    statusOk = true
    status = (
      <div className="status ok" role="status">
        <CheckCircle size={20} aria-hidden="true" />
        <p>{station ? `Current: ${station.name}, ${station.d.toFixed(1)} km away · ` : ''}Tide: {tideStation.name}</p>
      </div>
    )
  }

  // Where each forecast came from and how old it is, so a saved copy is never mistaken for a fresh one.
  const dataNote = (
    <p className="data-note">
      {tidal && forecast.data && <>NOAA predictions {forecast.data.fromCache ? 'saved' : 'retrieved'} {ageLabel(forecast.data.fetchedAt, now)}. </>}
      {wind.status === 'ready' && <>Wind forecast {wind.fromCache ? 'saved' : 'retrieved'} {ageLabel(wind.at, now)}{wind.fromCache ? ', no connection' : ''}. </>}
      {wind.status === 'error' && <>Wind forecast unavailable. </>}
      Eastern time.
    </p>
  )

  const monthNote = [...new Set(days.slice(0, 7).map(d => fmtDayChip(d).date.split(' ')[0]))].join(' / ')
  const stationLabel = station ? station.name : 'estimated from tides'

  const dayChips = (
    <ChipGroup label="Day" note={monthNote} value={dayIdx} className="days"
      options={days.slice(0, 7).map((d, i) => {
        const { weekday, date } = fmtDayChip(d)
        return { value: i, top: i === 0 ? 'Today' : weekday, main: date.split(' ')[1], name: fmtDay(d) }
      })}
      onChange={chooseDay} />
  )
  const lengthChips = (
    <ChipGroup label="Round trip" value={duration} className="lengths"
      options={DURATIONS.map(h => ({ value: h, main: String(h), unit: 'hr', name: `${h} hours` }))}
      onChange={chooseDuration} />
  )
  const drawBar = drawing ? (
    <div className="draw-bar">
      <button type="button" className="wide" aria-pressed={freehand} onClick={toggleFreehand}><Scribble size={18} aria-hidden="true" />Freehand {freehand ? 'on' : 'off'}</button>
      <button type="button" onClick={() => setStrokes(list => list.slice(0, -1))} disabled={!strokes.length}><ArrowCounterClockwise size={18} aria-hidden="true" />Undo</button>
      <button type="button" onClick={() => setStrokes([])} disabled={!strokes.length}><TrashSimple size={18} aria-hidden="true" />Clear route</button>
      <button type="button" className="primary" onClick={finishDrawing} disabled={drawPoints.length < 2}><Check size={18} aria-hidden="true" />Finish route</button>
      <button type="button" onClick={() => setDrawing(false)}><X size={18} aria-hidden="true" />Cancel</button>
    </div>
  ) : (
    <div className="draw-bar">
      <button type="button" onClick={startDrawing}><PencilSimple size={18} aria-hidden="true" />Draw route</button>
      <button type="button" onClick={clearRoute} disabled={cleared}><TrashSimple size={18} aria-hidden="true" />Clear route</button>
    </div>
  )
  const routeHint = (
    <p className="hint">
      {tidal ? (
        <>Out leg runs <b>{toward ? 'toward' : 'away from'}</b> {inlet.name}: paddle out on the <b>{toward ? 'ebb' : 'flood'}</b>,
        return on the <b>{toward ? 'flood' : 'ebb'}</b>.</>
      ) : (
        <>The river sets the current here, not the tide. The out leg runs <b>{route.flow === 'with' ? 'with' : 'against'}</b> the
        flow, so the return is <b>{route.flow === 'with' ? 'against' : 'with'}</b> it.</>
      )}{' '}Lines are approximate. Draw your own for an exact path.
      {route.note && <> <b>{route.note}</b></>}
    </p>
  )
  const stationPicker = tidal && (
    <details className="advanced">
      <summary>Current source: {stationLabel}</summary>
      <div className="field">
        <label className="field-label" htmlFor="station">Current station</label>
        <select id="station" value={stationChoice ?? (station ? stationKey(station) : NO_STATION)}
          onChange={e => { setStationChoice(e.target.value); resetPicks() }}>
          {stationOptions.map(s => <option key={stationKey(s)} value={stationKey(s)}>{s.name}{s.bin != null ? ` (bin ${s.bin})` : ''} · {s.d.toFixed(1)} km</option>)}
          <option value={NO_STATION}>Estimate from tides only</option>
        </select>
      </div>
    </details>
  )
  const windowsList = (
    <Windows windows={windows} selected={selected} day={day} nextDay={nextDay} sun={sun} duration={duration} approx={approx}
      loading={loadingForecast && !drawing} tidal={tidal} windStatus={wind.status} now={now} onSelect={chooseWindow} />
  )
  const readout = (
    <Readout time={time} route={route} events={events} tides={tides} wind={wind.data} windStatus={wind.status} tidal={tidal}
      approx={approx} max={maxMinutes} minutes={minutes} onMinutes={setManualMinutes} />
  )
  const chart = (
    <>
      <Chart day={day} nextDay={nextDay} sun={sun} events={events} tides={tides} approx={approx}
        window={trip} minutes={minutes} max={maxMinutes} now={now} onMinutes={setManualMinutes} />
      <ul className="legend" aria-label="Chart legend">
        <li><i className="sw sw-tide" />Tide height</li>
        <li><i className="sw sw-current" />Current (above line = flood, below = ebb)</li>
        <li><i className="sw sw-out" />Out leg</li>
        <li><i className="sw sw-back" />Return leg</li>
        <li><i className="sw sw-slack" />Turn at slack water</li>
        <li><i className="sw sw-night" />Night</li>
      </ul>
    </>
  )
  const lastHour = <LastHour gauge={gauge} observed={observed} tides={tides} predictionStationId={tideStation?.id} />
  const safety = (
    <aside className="safety" aria-label="Safety notes">
      <h2>Safety</h2>
      <ul>
        <li><b>Wear a PFD, check the marine forecast, and leave a float plan.</b></li>
        <li>Stay out of the inlet throats, where current runs hardest. Dashed rings on the map mark them.</li>
        <li>Predictions are astronomical. Wind, rain runoff and storm surge shift them.</li>
        <li>Your position on the map is a reference, not marine navigation, and a route on the map is not a promise that it is safe.</li>
      </ul>
      <p>Each window centers on the slack where the current flips: ride the tail of one current out and the start of the next one back.</p>
    </aside>
  )
  const mapView = (
    <MapView route={route} visible={!cleared} focus={regionFocus} window={trip} drawing={drawing} freehand={freehand} drawPoints={drawPoints}
      onDrawPoints={pts => setStrokes(list => [...list, pts])} stationMarker={stationMarker} arcgisKey={arcgisKey} compact={isMobile} online={online} />
  )
  const tripSummary = trip && !cleared && (
    <TripSummary trip={trip} day={day} nextDay={nextDay} sun={sun} duration={duration} tidal={tidal} approx={approx}
      windStatus={wind.status} active={Boolean(activeTrip)} now={now} onStart={startTrip} />
  )
  const activeTripView = activeTrip && tripOpen && (
    <ActiveTrip trip={activeTrip} gauge={tripGauge} observed={tripGauge ? observed : null} keepAwake={keepAwake} wake={wake} onKeepAwake={chooseKeepAwake}
      onMinimize={minimizeTrip} onOpenMap={openTripMap} onEnd={endTrip} onShare={() => shareText(activeSummaryText())} />
  )
  const tripBar = activeTrip && !tripOpen && <TripBar trip={activeTrip} onOpen={() => setTripOpen(true)} />

  if (!isMobile) {
    return (
      <>
        <header className="app-header">
          <div className="brand">
            <Waves size={28} aria-hidden="true" />
            <div>
              <h1>Paddle Tide &amp; Current Planner</h1>
              <p>First Coast, Florida and Georgia · NOAA predictions · Eastern time</p>
            </div>
          </div>
          <div className="header-tools"><OfflineStatus online={online} /><ThemeToggle /></div>
        </header>
        {tripBar}
        <div className="wrap">
          {mapView}
          <section id="panel" aria-label="Trip planner">
            {dayChips}
            {lengthChips}
            <CountyPicker scope={scope} bestCount={BEST.length} hasYours={Boolean(customRoute)}
              countyCount={name => inCounty(name).length} sectionCount={(county, section) => inSection(county, section).length}
              onBest={chooseBest} onCounty={chooseCounty} onSection={chooseSection} onYours={chooseYours} />
            <div className="field">
              <label className="field-label" htmlFor="route">Routes <span className="field-note">{scopeLabel}</span></label>
              <select id="route" value={cleared ? '' : routeId} onChange={e => chooseRoute(e.target.value)}>
                {cleared && <option value="" disabled>Choose a route…</option>}
                {scopeRoutes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            {drawBar}
            {cleared ? (
              <p className="empty">No route on the map. Pick one above, or draw your own.</p>
            ) : (
              <>
                {routeHint}
                {stationPicker}
                {status}

                <h2>Launch windows</h2>
                {windowsList}
                {trip && now <= trip.back && (
                  <div className="start-row">
                    <button type="button" className="primary" onClick={startTrip}><Play size={18} aria-hidden="true" />Start trip</button>
                    <span className="hint">Opens On the Water: countdowns to the turn and the return.</span>
                  </div>
                )}
                {dataNote}

                {tidal && (<>
                  <h2>Conditions</h2>
                  {lastHour}
                  {readout}
                  {chart}
                </>)}
                <details className="hint settings">
                  <summary>Save trip summary</summary>
                  <SaveSummary getText={summaryText} />
                </details>
              </>
            )}

            <MapSettings hasKey={Boolean(arcgisKey)} onChange={() => setArcgisKey(resolveArcgisKey())} />
            {safety}
          </section>
        </div>
        {activeTripView}
      </>
    )
  }

  // ---------- phone: four tabs over one shared state ----------
  return (
    <div className="m-shell">
      <header className="app-header m-header">
        <div className="brand">
          <Waves size={24} aria-hidden="true" />
          <h1>{TAB_TITLES[tab]}</h1>
        </div>
        <div className="header-tools"><OfflineStatus online={online} /><ThemeToggle /></div>
      </header>

      <main className="m-main">
        <section className="m-tab m-plan" hidden={tab !== 'plan'} aria-label="Plan">
          <p className="m-date">{fmtDay(day)}</p>
          <RouteCard route={route} cleared={cleared} favorite={favorites.includes(route.id)} onToggleFavorite={() => setFavorites(toggleFavorite(route.id))}
            onChange={() => setPickerOpen(true)} onDraw={drawOnMap} />
          {dayChips}
          {lengthChips}
          {cleared ? (
            <p className="empty">No route on the map. Choose one above, or draw your own.</p>
          ) : (
            <>
              {tripSummary}
              {!statusOk && status}
              {dataNote}
              <h2 id="windows">Launch windows</h2>
              {windowsList}
              {routeHint}
            </>
          )}
        </section>

        <section className="m-tab m-map" hidden={tab !== 'map'} aria-label="Map">
          {mapView}
          {drawing ? (
            <div className="m-draw">{status}{drawBar}</div>
          ) : (
            <details className="m-sum">
              <summary>
                <span className="m-sum-head">
                  <span className="m-sum-name">{cleared ? 'No route on the map' : route.name}</span>
                  {!cleared && <span className="m-sum-meta">{duration} hr · {trip ? 'Selected trip' : 'No trip fits this day'} · {fmtDay(day)}</span>}
                  {!cleared && trip && (
                    <span className="m-sum-times">
                      <span className="t-out">Launch {fmtClock(trip.launch)}</span>
                      <span className="t-turn">Turn {fmtClock(trip.turn)}</span>
                      <span className="t-back">Return {fmtClock(trip.back)}</span>
                    </span>
                  )}
                </span>
                <CaretDown size={18} aria-hidden="true" />
                <span className="sr">Show route details and drawing tools</span>
              </summary>
              {!cleared && routeHint}
              {drawBar}
            </details>
          )}
        </section>

        <section className="m-tab m-tides" hidden={tab !== 'tides'} aria-label="Tides and wind">
          <p className="m-date">{fmtDay(day)}{!cleared && <> · {route.name}</>}</p>
          {cleared ? <p className="empty">Choose a route on the Plan tab to see its tides.</p> : (
            <>
              {status}
              <h2>Predicted</h2>
              {readout}
              {tidal && chart}
              {dataNote}
              {tidal && <><h2>Measured</h2>{lastHour}{stationPicker}</>}
            </>
          )}
        </section>

        <section className="m-tab m-more" hidden={tab !== 'more'} aria-label="More">
          <h2>Trip</h2>
          {activeTrip ? (
            <button type="button" className="primary block" onClick={() => setTripOpen(true)}><Waves size={18} aria-hidden="true" />Open On the Water</button>
          ) : trip && !cleared && now <= trip.back ? (
            <button type="button" className="primary block" onClick={startTrip}><Play size={18} aria-hidden="true" />Start trip</button>
          ) : null}
          <p className="field-label save-label">Save trip summary</p>
          <SaveSummary getText={activeTrip ? activeSummaryText : summaryText} />

          <h2>Forecast data</h2>
          <dl className="ro-grid more-grid">
            <dt>Connection</dt><dd>{online ? 'Online' : 'Offline. Map tiles and live gauges need a connection.'}</dd>
            {tidal && <><dt>Predictions</dt><dd>{forecast.data ? `${forecast.data.fromCache ? 'Saved' : 'Retrieved'} ${ageLabel(forecast.data.fetchedAt, now)}, ${sourceText(forecast.data)}` : forecast.status === 'error' ? 'Unavailable' : 'Loading'}</dd></>}
            <dt>Wind</dt><dd>{wind.status === 'ready' ? `NWS hourly, ${wind.fromCache ? 'saved' : 'retrieved'} ${ageLabel(wind.at, now)}` : wind.status === 'error' ? 'Unavailable' : 'Loading'}</dd>
            <dt>Offline app</dt><dd>{typeof navigator !== 'undefined' && navigator.serviceWorker?.controller ? 'Saved on this device. It opens without signal.' : 'Not saved yet. Open it once online, then reload.'}</dd>
          </dl>
          <button type="button" onClick={() => setRevision(r => r + 1)} disabled={!online}><ArrowCounterClockwise size={18} aria-hidden="true" />Refresh forecasts</button>
          {stationPicker}

          <h2>Map</h2>
          <MapSettings hasKey={Boolean(arcgisKey)} onChange={() => setArcgisKey(resolveArcgisKey())} />
          {safety}
          <p className="version">{VERSION}</p>
        </section>
      </main>

      {tripBar}
      <MobileNav tab={tab} onChange={setTab} />
      {pickerOpen && (
        <MobileRoutePicker routes={ROUTES} customRoute={customRoute} currentId={cleared ? null : routeId} favorites={favorites} recents={recents}
          onPick={pickRoute} onToggleFavorite={id => setFavorites(toggleFavorite(id))} onDraw={drawOnMap} onClose={() => setPickerOpen(false)} />
      )}
      {activeTripView}
    </div>
  )
}
