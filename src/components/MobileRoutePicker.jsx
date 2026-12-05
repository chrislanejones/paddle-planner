import { useEffect, useMemo, useRef, useState } from 'react'
import { COUNTIES } from '../lib/counties.js'
import { filterRoutes, groupByCounty, isFresh, pickIds } from '../lib/routeSearch.js'
import CountyPicker from './CountyPicker.jsx'
import { CaretDown, Check, MagnifyingGlass, MapTrifold, PencilSimple, Star, X } from './icons.js'

const WATER = [['all', 'All', 'All water'], ['tidal', 'Tidal', 'Tidal'], ['fresh', 'Fresh', 'Freshwater']]
const waterLabel = route => (isFresh(route) ? 'Freshwater' : 'Tidal')
const meta = route => [route.county ? `${route.county} County` : 'Drawn by you', route.section, waterLabel(route)].filter(Boolean).join(' · ')

// The route on the Plan tab: the full name (never cut short), where it is, and the way into the picker.
export function RouteCard({ route, cleared, favorite, onToggleFavorite, onChange, onDraw }) {
  return (
    <section className="route-card" aria-labelledby="route-card-title">
      <div className="route-card-row">
        <div className="route-card-text">
          <p className="route-card-label" id="route-card-title">Selected route</p>
          {cleared ? <p className="route-card-name route-card-empty">No route on the map</p> : (
            <>
              <p className="route-card-name">{route.name}</p>
              <p className="route-card-meta">{meta(route)}</p>
            </>
          )}
        </div>
        {!cleared && route.id !== 'custom' && (
          <button type="button" className="icon-btn star" aria-pressed={favorite} onClick={onToggleFavorite}
            aria-label={favorite ? `Remove ${route.name} from favorites` : `Add ${route.name} to favorites`}>
            <Star size={22} weight={favorite ? 'fill' : 'regular'} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="route-card-actions">
        <button type="button" className="change" onClick={onChange}>Change route<CaretDown size={18} aria-hidden="true" /></button>
        <button type="button" onClick={onDraw} aria-label="Draw your own route"><PencilSimple size={18} aria-hidden="true" />Draw</button>
      </div>
    </section>
  )
}

function RouteRow({ route, current, favorite, onPick, onToggleFavorite }) {
  return (
    <li className="pick-row">
      <button type="button" className="pick-main" aria-current={current ? 'true' : undefined} onClick={() => onPick(route.id)}>
        <span className="pick-name">{route.name}</span>
        <span className="pick-meta">{current && <span className="pick-sel"><Check size={14} aria-hidden="true" />Selected</span>}{meta(route)}</span>
      </button>
      {route.id !== 'custom' && (
        <button type="button" className="icon-btn star" aria-pressed={favorite} onClick={() => onToggleFavorite(route.id)}
          aria-label={favorite ? `Remove ${route.name} from favorites` : `Add ${route.name} to favorites`}>
          <Star size={22} weight={favorite ? 'fill' : 'regular'} aria-hidden="true" />
        </button>
      )}
    </li>
  )
}

function Group({ title, routes, ...rest }) {
  if (!routes.length) return null
  return (
    <section className="pick-group">
      <h3 className="pick-title">{title} <span className="pick-count">{routes.length}</span></h3>
      <ul className="pick-list">
        {routes.map(r => <RouteRow key={r.id} route={r} current={r.id === rest.currentId} favorite={rest.favorites.includes(r.id)} onPick={rest.onPick} onToggleFavorite={rest.onToggleFavorite} />)}
      </ul>
    </section>
  )
}

// Full-screen route chooser for phones: search across every preset, filter by water and county, favorites and
// recently viewed on top, and the county map as an optional way to browse.
export default function MobileRoutePicker({ routes, customRoute, currentId, favorites, recents, onPick, onToggleFavorite, onDraw, onClose }) {
  const [query, setQuery] = useState('')
  const [water, setWater] = useState('all')
  const [county, setCounty] = useState('')
  const [section, setSection] = useState('')
  const [showMap, setShowMap] = useState(false)
  const titleRef = useRef(null)

  useEffect(() => {
    titleRef.current?.focus() // not the search box: that would raise the keyboard over the list
    const opener = document.activeElement
    const onKey = e => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', onKey)
    document.documentElement.classList.add('sheet-open')
    return () => {
      removeEventListener('keydown', onKey)
      document.documentElement.classList.remove('sheet-open')
      if (opener instanceof HTMLElement) opener.focus?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per opening
  }, [])

  const all = useMemo(() => (customRoute ? [...routes, customRoute] : routes), [routes, customRoute])
  const filtering = Boolean(query.trim() || water !== 'all' || county)
  const results = useMemo(() => filterRoutes(routes, { query, water, county, section }), [routes, query, water, county, section])
  const favs = useMemo(() => pickIds(favorites, all), [favorites, all])
  const recent = useMemo(() => pickIds(recents, all), [recents, all])
  const counts = useMemo(() => Object.fromEntries(COUNTIES.map(c => [c.name, routes.filter(r => r.county === c.name).length])), [routes])
  const scope = section ? { kind: 'section', county, section } : county ? { kind: 'county', county } : { kind: 'best' }
  const rowProps = { currentId, favorites, onPick, onToggleFavorite }

  const clearFilters = () => { setQuery(''); setWater('all'); setCounty(''); setSection('') }

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div className="sheet-head">
        <h2 id="sheet-title" ref={titleRef} tabIndex={-1}>Choose a route</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close route picker"><X size={22} aria-hidden="true" /></button>
      </div>
      <div className="sheet-tools">
        <label className="search">
          <MagnifyingGlass size={20} aria-hidden="true" />
          <span className="sr">Search routes</span>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={`Search ${routes.length} routes`}
            enterKeyHint="search" autoComplete="off" />
        </label>
        <div className="sheet-filters">
          <div role="group" aria-label="Water" className="segments water">
            {WATER.map(([value, label, name]) => (
              <button key={value} type="button" className="seg" aria-pressed={water === value} aria-label={name} onClick={() => setWater(value)}>
                <span className="seg-text">{label}</span>
              </button>
            ))}
          </div>
          <select aria-label="County" value={county} onChange={e => { setCounty(e.target.value); setSection('') }}>
            <option value="">All counties</option>
            {COUNTIES.filter(c => counts[c.name]).map(c => <option key={c.name} value={c.name}>{c.name} ({counts[c.name]})</option>)}
          </select>
        </div>
        <button type="button" className="map-toggle" aria-expanded={showMap} onClick={() => setShowMap(v => !v)}>
          <MapTrifold size={18} aria-hidden="true" />{showMap ? 'Hide county map' : 'Browse on the county map'}
        </button>
      </div>

      <div className="sheet-body">
        {showMap && (
          <CountyPicker scope={scope} showList={false} bestCount={routes.length} hasYours={false}
            countyCount={name => counts[name] ?? 0}
            sectionCount={(c, s) => routes.filter(r => r.county === c && r.section === s).length}
            onBest={() => { setCounty(''); setSection('') }}
            onCounty={name => { setCounty(name); setSection('') }}
            onSection={s => setSection(s ?? '')} onYours={() => {}} />
        )}

        {filtering ? (
          <>
            <p className="pick-summary" role="status">
              {results.length ? `${results.length} ${results.length === 1 ? 'route' : 'routes'}` : 'No routes match.'}
              {section && ` in ${section}`}
              {' '}<button type="button" className="link" onClick={clearFilters}>Clear filters</button>
            </p>
            <Group title="Results" routes={results} {...rowProps} />
          </>
        ) : (
          <>
            <Group title="Favorites" routes={favs} {...rowProps} />
            {!favs.length && <p className="pick-hint">Tap the star on a route to keep it at the top.</p>}
            <Group title="Recently viewed" routes={recent} {...rowProps} />
            {customRoute && <Group title="Your route" routes={[customRoute]} {...rowProps} />}
            {groupByCounty(routes).map(g => <Group key={g.county} title={`${g.county} County`} routes={g.routes} {...rowProps} />)}
          </>
        )}
        <button type="button" className="draw-own" onClick={onDraw}><PencilSimple size={18} aria-hidden="true" />Draw your own route on the map</button>
      </div>
    </div>
  )
}
