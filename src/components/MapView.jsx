import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { useGeolocation } from '../hooks/useGeolocation.js'
import { Crosshair, GpsFix, NavigationArrow, Path, StackSimple, X } from './icons.js'
import { INLETS } from '../lib/routes.js'
import { bearing, fmtClock, offsetLine } from '../lib/planner.js'
import { storage } from '../lib/storage.js'
import { MAX_TILE_RETRIES, createTileTracker } from '../lib/tileProgress.js'
import { simplifyStroke } from '../lib/freehand.js'

const STATIC = 'https://static-map-tiles-api.arcgis.com/arcgis/rest/services/static-basemap-tiles-service/v1'
const ESRI_ATTRIBUTION = 'Powered by <a href="https://www.esri.com">Esri</a> | Esri, TomTom, Garmin, FAO, NOAA, USGS'
const NOAA_CHART = 'https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/WMSServer'
export const DEFAULT_BASEMAP = 'NOAA Nautical Chart'
const DRAW_INK = '#0b2233'
// A drag shorter than this is a tap. The tolerance is how far (in screen pixels) thinning may move a traced line.
const MIN_STROKE_PX = 10
const STROKE_TOLERANCE_PX = 4
const roundLatLng = ll => [+ll.lat.toFixed(5), +ll.lng.toFixed(5)]

// The map is always light (a chart), so these stay fixed across themes and read on every base layer
// thanks to the white casing. They mirror --out, --back, --slack and --hazard in tokens.css.
const ROUTE = { out: '#0b7a3e', back: '#0a62a3', slack: '#b45f06', hazard: '#b3195f', casing: '#ffffff' }
const INLET_RING_METERS = 700 // approximate: the danger zone is wider in an outgoing ebb
// The position dot mirrors --focus: a blue that is not the dashed return-leg blue.
const YOU = '#0a4fb4'
const ROUTE_FIT = { padding: [48, 48], maxZoom: 15 }

const arrowIcon = (deg, color, size = 18) => L.divIcon({
  className: 'arrow-icon', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  html: `<svg width="${size}" height="${size}" viewBox="0 0 20 20" style="transform:rotate(${deg}deg)"><path d="M10 1 L17 17 L10 13 L3 17 Z" fill="${color}" stroke="#ffffff" stroke-width="1.6"/></svg>`,
})

function buildBasemaps(key) {
  const bases = {}
  // 512px tiles mean about a quarter as many requests per screen as the default 256px.
  const chart = L.tileLayer.wms(NOAA_CHART, {
    layers: '1,2,3,4,5,6,7', format: 'image/png', transparent: true, version: '1.3.0', maxZoom: 19,
    tileSize: 512, keepBuffer: 1, updateWhenZooming: false,
    attribution: 'NOAA Office of Coast Survey · not for navigation',
  })
  // NOAA's server intermittently answers a tile with an HTML "Web Adaptor could not access any server
  // machines" page (HTTP 200), which the browser blocks as a bad image and Leaflet leaves as a hole.
  // Reproduced at roughly 1 in 8 requests under a normal pan, so retry with a short exponential back-off (150 ms, then doubling, capped at 4 s).
  chart.on('tileerror', ({ tile }) => {
    tile.retries = (tile.retries ?? 0) + 1
    if (tile.retries > MAX_TILE_RETRIES) return
    const delay = Math.min(4000, 150 * 2 ** (tile.retries - 1)) * (0.75 + Math.random() * 0.5)
    setTimeout(() => {
      if (tile.isConnected) tile.src = `${tile.src.split('&_r=')[0]}&_r=${Date.now()}`
    }, delay)
  })
  bases[DEFAULT_BASEMAP] = chart
  bases.OpenStreetMap = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' })
  if (key) {
    const token = encodeURIComponent(key)
    const styled = style => L.tileLayer(`${STATIC}/${style}/static/tile/{z}/{y}/{x}?token=${token}`,
      { tileSize: 512, zoomOffset: -1, maxZoom: 19, attribution: ESRI_ATTRIBUTION })
    bases['ArcGIS Navigation'] = styled('arcgis/navigation')
    bases['ArcGIS Outdoor'] = styled('arcgis/outdoor')
    bases['ArcGIS Satellite'] = L.layerGroup([
      L.tileLayer(`https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${token}`,
        { maxZoom: 19, attribution: 'Esri, Maxar, Earthstar Geographics' }),
      styled('arcgis/imagery/labels'),
    ])
  }
  return bases
}

// Imperative Leaflet wrapped in effects. Each effect owns one layer group so
// a change in one prop never rebuilds the rest of the map.
// compact: phone layout. The base layers move from Leaflet's small corner control to a larger Layers button.
export default function MapView({ route, visible = true, focus, window: trip, drawing, freehand, drawPoints, onDrawPoints, stationMarker, arcgisKey, compact = false, online = true }) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const layersRef = useRef({})
  const handledFocusRef = useRef(0)
  const onDrawPointsRef = useRef(onDrawPoints)
  const drawingRef = useRef(drawing)
  const skipClickRef = useRef(false)
  const tracker = useRef(createTileTracker()).current
  const [load, setLoad] = useState({ total: 0, done: 0, pending: 0, retrying: 0, failed: 0 })
  const [slow, setSlow] = useState(false)
  const basesRef = useRef({})
  const [base, setBase] = useState({ names: [], current: '' })
  const [layersOpen, setLayersOpen] = useState(false)
  // A fit asked for while the map is hidden on another tab waits here until the map has a real size again.
  const pendingFitRef = useRef(null)
  const [tracking, setTracking] = useState(false)
  const [follow, setFollow] = useState(false)
  const centeredRef = useRef(false)
  const geo = useGeolocation(tracking)
  useEffect(() => { onDrawPointsRef.current = onDrawPoints; drawingRef.current = drawing })

  const fit = (bounds, options) => {
    const map = mapRef.current
    const box = map.getContainer()
    if (!box.clientWidth || !box.clientHeight) { pendingFitRef.current = [bounds, options]; return }
    pendingFitRef.current = null
    map.fitBounds(bounds, options)
  }

  useEffect(() => {
    const map = L.map(containerRef.current).setView([29.85, -81.28], 11)
    mapRef.current = map
    layersRef.current = {
      hazard: L.layerGroup().addTo(map),
      route: L.layerGroup().addTo(map),
      station: L.layerGroup().addTo(map),
      location: L.layerGroup().addTo(map),
      draw: L.layerGroup().addTo(map),
    }
    INLETS.forEach(inlet => {
      L.circle([inlet.lat, inlet.lng], {
        radius: INLET_RING_METERS, color: ROUTE.hazard, weight: 2, dashArray: '6 6', fillColor: ROUTE.hazard, fillOpacity: 0.08,
      }).bindTooltip(`${inlet.name}: strongest current. Stay out of the throat. Ring is approximate.`).addTo(layersRef.current.hazard)
      L.circleMarker([inlet.lat, inlet.lng], { radius: 5, color: '#ffffff', weight: 2, fillColor: ROUTE.hazard, fillOpacity: 1 })
        .addTo(layersRef.current.hazard)
    })
    map.on('click', e => {
      // A mouse fires a click at the end of a freehand stroke too; that one is not a tap.
      if (skipClickRef.current) { skipClickRef.current = false; return }
      if (drawingRef.current) onDrawPointsRef.current([roundLatLng(e.latlng)])
    })
    map.on('baselayerchange', e => {
      storage.set('pp_basemap', e.name)
      map.getContainer().dataset.base = e.name
    })
    // Panning the map by hand means the paddler wants to look elsewhere, so the map stops following them.
    map.on('dragstart', () => setFollow(false))
    // The panel beside the map settles after the first paint (fonts, scrollbar), so Leaflet can start with a stale size
    // and leave part of the map blank. Telling it whenever the box changes keeps every tile in view. On a phone the map
    // sits on a tab that is hidden (zero size) most of the time: skip those sizes so Leaflet keeps its last real one,
    // and when the tab shows again, run any fit that was asked for while it was hidden.
    const observer = new ResizeObserver(() => {
      const box = containerRef.current
      if (!box?.clientWidth || !box.clientHeight) return
      const old = map.getSize()
      map.invalidateSize({ pan: !(old.x && old.y) }) // first real size: keep the center, not the top-left corner
      const pending = pendingFitRef.current
      if (pending) { pendingFitRef.current = null; map.fitBounds(...pending) }
    })
    observer.observe(containerRef.current)
    return () => { observer.disconnect(); map.remove(); mapRef.current = null; layersRef.current = {} }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const bases = buildBasemaps(arcgisKey)
    // Report every tile to the tracker. A rAF batches the many events a pan fires into one update.
    let frame = 0
    const sync = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; setLoad(tracker.summary()) }) }
    const watch = layer => {
      if (layer instanceof L.LayerGroup) { layer.eachLayer(watch); return }
      layer.on('tileloadstart', e => { tracker.start(e.tile); sync() })
      layer.on('tileload', e => { tracker.done(e.tile); sync() })
      layer.on('tileerror', e => { tracker.error(e.tile); sync() })
      layer.on('tileunload', e => { tracker.unload(e.tile); sync() })
      // A zoom that starts before the old zoom's tiles finish makes Leaflet drop them with 'tileabort', not
      // 'tileunload'. Without this they stay "loading" forever and the bar sticks at, say, 6 of 13.
      layer.on('tileabort', e => { tracker.unload(e.tile); sync() })
    }
    Object.values(bases).forEach(watch)
    const saved = storage.get('pp_basemap')
    const name = bases[saved] ? saved : DEFAULT_BASEMAP
    bases[name].addTo(map)
    map.getContainer().dataset.base = name
    basesRef.current = bases
    setBase({ names: Object.keys(bases), current: name })
    const control = compact ? null : L.control.layers(bases, null, { position: 'topright', collapsed: true }).addTo(map)
    const track = e => { if (e.layer && Object.values(bases).includes(e.layer)) setBase(b => ({ ...b, current: Object.keys(bases).find(k => bases[k] === e.layer) })) }
    map.on('baselayerchange', track)
    return () => {
      cancelAnimationFrame(frame)
      tracker.clear()
      map.off('baselayerchange', track)
      if (control) map.removeControl(control)
      Object.values(bases).forEach(layer => map.removeLayer(layer))
    }
  }, [arcgisKey, tracker, compact])

  const chooseBase = name => {
    const map = mapRef.current
    const bases = basesRef.current
    if (!bases[name]) return
    Object.values(bases).forEach(layer => { if (layer !== bases[name]) map.removeLayer(layer) })
    bases[name].addTo(map)
    storage.set('pp_basemap', name)
    map.getContainer().dataset.base = name
    setBase(b => ({ ...b, current: name }))
    setLayersOpen(false)
  }

  // Hold the bar back for a moment so a quick load never flashes it.
  const busy = load.pending > 0
  useEffect(() => {
    if (!busy) { setSlow(false); return undefined }
    const timer = setTimeout(() => setSlow(true), 350)
    return () => clearTimeout(timer)
  }, [busy])
  const retryTiles = () => {
    tracker.clear()
    mapRef.current.eachLayer(layer => { if (layer instanceof L.TileLayer) layer.redraw() })
  }

  useEffect(() => {
    mapRef.current.getContainer().style.cursor = drawing ? 'crosshair' : ''
  }, [drawing])

  useEffect(() => {
    const map = mapRef.current
    if (!visible || route.pts.length < 2) return
    if (focus && focus.key !== handledFocusRef.current) return // a region pick is moving the map instead
    const bounds = L.polyline(route.pts).getBounds()
    // A route the visitor just drew is already on screen: leave their zoom and position alone.
    if (route.id === 'custom' && map.getSize().x > 0 && map.getBounds().contains(bounds)) return
    fit(bounds, { padding: [60, 60], maxZoom: 14 })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- focus is read only when the route changes
  }, [route, visible])

  // Picking a region frames every route in it, so the map moves to where the routes are.
  useEffect(() => {
    if (!focus?.key || focus.key === handledFocusRef.current) return
    handledFocusRef.current = focus.key
    if (focus.pts.length > 1) fit(L.polyline(focus.pts).getBounds(), { padding: [30, 30], maxZoom: focus.maxZoom ?? 12 })
  }, [focus])

  useEffect(() => {
    const layer = layersRef.current.route
    layer.clearLayers()
    if (!visible || drawing || route.pts.length < 2) return
    const pts = route.pts
    const back = offsetLine(pts.slice().reverse(), 45)
    L.polyline(pts, { color: ROUTE.casing, weight: 10, opacity: 0.9, interactive: false }).addTo(layer)
    L.polyline(back, { color: ROUTE.casing, weight: 8, opacity: 0.9, interactive: false }).addTo(layer)
    L.polyline(pts, { color: ROUTE.out, weight: 5, opacity: 1, interactive: false }).addTo(layer)
    L.polyline(back, { color: ROUTE.back, weight: 4, dashArray: '8 8', interactive: false }).addTo(layer)
    const arrows = (line, color) => line.slice(0, -1).forEach((a, i) => {
      const b = line[i + 1]
      L.marker([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], { icon: arrowIcon(bearing(a, b), color), interactive: false }).addTo(layer)
    })
    arrows(pts, ROUTE.out)
    arrows(back, ROUTE.back)
    const startLabel = trip ? `Launch ${fmtClock(trip.launch)}<br>Return ${fmtClock(trip.back)}` : 'Start'
    // Put the turnaround label on the side away from the route so it never covers the line or the current badge.
    const endBelow = pts.at(-1)[0] <= pts.at(-2)[0]
    const endLabel = trip ? `Turn ${fmtClock(trip.turn)}<br><small>slack, current flips</small>` : 'Turnaround'
    L.circleMarker(pts[0], { radius: 8, color: ROUTE.out, fillColor: '#ffffff', fillOpacity: 1, weight: 4 })
      .bindTooltip(startLabel, { permanent: true, direction: 'left', className: 'lbl out', offset: [-10, 0] }).addTo(layer)
    L.marker(pts.at(-1), { icon: L.divIcon({ className: 'turn-mark', html: '<span class="turn-diamond"></span>', iconSize: [18, 18], iconAnchor: [9, 9] }) })
      .bindTooltip(endLabel, { permanent: true, direction: endBelow ? 'bottom' : 'top', className: 'lbl turn', offset: [0, endBelow ? 14 : -14] }).addTo(layer)
  }, [route, visible, trip, drawing])

  useEffect(() => {
    const layer = layersRef.current.draw
    layer.clearLayers()
    if (!drawing) return
    if (drawPoints.length) L.polyline(drawPoints, { color: DRAW_INK, weight: 3, dashArray: '4 6' }).addTo(layer)
    // A traced creek can leave dozens of points, so the bends between launch and the last point get small dots.
    const last = drawPoints.length - 1
    drawPoints.forEach((p, i) => L.circleMarker(p, {
      radius: i && i !== last ? 3 : 6, color: '#ffffff', weight: i && i !== last ? 1 : 2, fillColor: i ? DRAW_INK : ROUTE.out, fillOpacity: 1,
    }).addTo(layer))
  }, [drawing, drawPoints])

  // Freehand: a one-finger drag (or mouse drag) traces the route instead of panning. The trace shows live, then is
  // thinned to the points that matter and added as one stroke. A tap still adds a single point through the click
  // handler, and a second finger cancels the trace so pinch zoom keeps working.
  useEffect(() => {
    const map = mapRef.current
    if (!drawing || !freehand) return undefined
    const box = map.getContainer()
    map.dragging.disable()
    box.classList.add('freehand')
    let stroke = null
    const pointAt = e => {
      const pt = map.mouseEventToContainerPoint(e)
      return { xy: [pt.x, pt.y], ll: map.containerPointToLatLng(pt) }
    }
    const cancel = () => { if (stroke) { stroke.line.remove(); stroke = null } }
    const down = e => {
      if (stroke) { cancel(); return }
      if (e.button !== 0 || e.target.closest('.leaflet-control')) return
      try { box.setPointerCapture(e.pointerId) } catch { /* not a live pointer */ } // keep tracing past the map's edge
      const first = pointAt(e)
      stroke = { id: e.pointerId, pts: [first], moved: 0, line: L.polyline([first.ll], { color: DRAW_INK, weight: 3 }).addTo(layersRef.current.draw) }
    }
    const move = e => {
      if (!stroke || e.pointerId !== stroke.id) return
      const p = pointAt(e)
      const [lx, ly] = stroke.pts.at(-1).xy
      const step = Math.hypot(p.xy[0] - lx, p.xy[1] - ly)
      if (step < 3) return
      stroke.moved += step
      stroke.pts.push(p)
      stroke.line.addLatLng(p.ll)
    }
    const up = e => {
      if (!stroke || e.pointerId !== stroke.id) return
      const { pts, moved } = stroke
      cancel()
      if (moved < MIN_STROKE_PX) return // a tap: the click handler adds it
      const kept = simplifyStroke(pts.map(p => p.xy), STROKE_TOLERANCE_PX).map(i => roundLatLng(pts[i].ll))
      onDrawPointsRef.current(kept)
      skipClickRef.current = true
      setTimeout(() => { skipClickRef.current = false }, 0)
    }
    box.addEventListener('pointerdown', down)
    box.addEventListener('pointermove', move)
    box.addEventListener('pointerup', up)
    box.addEventListener('pointercancel', cancel)
    return () => {
      cancel()
      box.removeEventListener('pointerdown', down)
      box.removeEventListener('pointermove', move)
      box.removeEventListener('pointerup', up)
      box.removeEventListener('pointercancel', cancel)
      box.classList.remove('freehand')
      map.dragging.enable()
    }
  }, [drawing, freehand])

  useEffect(() => {
    const layer = layersRef.current.station
    layer.clearLayers()
    if (!stationMarker) return
    const { lat, lng, name, label, dir } = stationMarker
    if (Number.isFinite(dir)) L.marker([lat, lng], { icon: arrowIcon(dir, '#b45309', 26) }).addTo(layer)
    const badge = document.createElement('span')
    badge.className = 'cur-badge'
    badge.textContent = label
    const tip = document.createElement('span')
    tip.textContent = name // station names come from NOAA: never inject as HTML
    L.marker([lat, lng], { icon: L.divIcon({ className: 'arrow-icon', iconAnchor: [-14, 10], html: badge }) })
      .bindTooltip(tip).addTo(layer)
  }, [stationMarker])

  // Your position: a dot with a ring as wide as the reported accuracy. The first fix centers the map; after that it
  // only moves the map while Follow is on.
  useEffect(() => {
    const layer = layersRef.current.location
    layer.clearLayers()
    const p = geo.position
    if (!p) return
    L.circle([p.lat, p.lng], { radius: p.accuracy, color: YOU, weight: 1, fillColor: YOU, fillOpacity: 0.12, interactive: false }).addTo(layer)
    L.circleMarker([p.lat, p.lng], { radius: 8, color: '#ffffff', weight: 3, fillColor: YOU, fillOpacity: 1 })
      .bindTooltip('Your position. A reference, not navigation.').addTo(layer)
    const map = mapRef.current
    if (!centeredRef.current) {
      centeredRef.current = true
      map.setView([p.lat, p.lng], Math.max(map.getZoom(), 14))
    } else if (follow) {
      map.panTo([p.lat, p.lng])
    }
  }, [geo.position, follow])

  const locate = () => {
    if (!tracking) { centeredRef.current = false; setTracking(true); return }
    const p = geo.position
    if (p) mapRef.current.setView([p.lat, p.lng], Math.max(mapRef.current.getZoom(), 14))
  }
  const stopTracking = () => { setTracking(false); setFollow(false) }
  const fitRoute = () => { if (visible && route.pts.length > 1) fit(L.polyline(route.pts).getBounds(), ROUTE_FIT) }

  const percent = load.total ? Math.round(100 * load.done / load.total) : 0
  const gaveUp = !busy && load.failed > 0
  let locationNote = null
  if (tracking) {
    locationNote = geo.status === 'error' ? geo.error
      : geo.position ? `Your position, within about ${Math.max(1, Math.round(geo.position.accuracy))} m. A reference only, not navigation.`
        : geo.error || 'Finding your position…'
  }
  return (
    <div className="map-wrap">
      <div id="map" ref={containerRef} role="application" aria-label="Map of the selected paddling route" />
      <div className="map-tools">
        {compact && base.names.length > 1 && (
          <div className="map-layers">
            <button type="button" className="map-tool" aria-expanded={layersOpen} aria-label="Map layers" title="Map layers" onClick={() => setLayersOpen(o => !o)}>
              <StackSimple size={24} aria-hidden="true" />
            </button>
            {layersOpen && (
              <fieldset className="map-layer-list">
                <legend>Base map</legend>
                {base.names.map(name => (
                  <label key={name}><input type="radio" name="basemap" checked={base.current === name} onChange={() => chooseBase(name)} />{name}</label>
                ))}
              </fieldset>
            )}
          </div>
        )}
        <button type="button" className="map-tool" aria-label="Fit route" title="Fit route" onClick={fitRoute} disabled={!visible || route.pts.length < 2}>
          <Path size={24} aria-hidden="true" />
        </button>
        <button type="button" className="map-tool" aria-pressed={tracking} aria-label={tracking ? 'Center on my location' : 'Show my location'} title="My location" onClick={locate}>
          {tracking ? <GpsFix size={24} weight="fill" aria-hidden="true" /> : <Crosshair size={24} aria-hidden="true" />}
        </button>
        {tracking && (
          <>
            <button type="button" className="map-tool" aria-pressed={follow} aria-label="Follow my location" title="Follow" onClick={() => setFollow(f => !f)} disabled={!geo.position}>
              <NavigationArrow size={24} weight={follow ? 'fill' : 'regular'} aria-hidden="true" />
            </button>
            <button type="button" className="map-tool" aria-label="Stop location tracking" title="Stop location" onClick={stopTracking}>
              <X size={24} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      {locationNote && <p className={`map-note${geo.status === 'error' ? ' error' : ''}`} role="status">{locationNote}</p>}
      {!online ? (
        <div className="map-load" role="status">
          <div className="map-load-row"><span>Offline. Chart tiles need a connection, so parts of the map may stay blank. The route and your position still draw.</span></div>
        </div>
      ) : ((busy && slow) || gaveUp) && (
        <div className="map-load" role="status">
          <div className="map-load-row">
            <span>
              {gaveUp ? 'Some map tiles didn’t load.'
                : load.retrying > 0 ? `The chart server is slow. Retrying ${load.retrying} of ${load.total} tiles…`
                  : `Loading map… ${load.done} of ${load.total} tiles`}
            </span>
            {gaveUp && <button type="button" onClick={retryTiles}>Try again</button>}
          </div>
          {busy && (
            <div className="map-bar" role="progressbar" aria-label="Map tiles loaded" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              <span style={{ width: `${percent}%` }} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
