import test from 'node:test'
import assert from 'node:assert/strict'
import { filterRoutes, groupByCounty, normalize, pickIds } from './routeSearch.js'
import { PRESETS } from './routes.js'
import { sectionOf } from './counties.js'

const ROUTES = PRESETS.map(r => ({ ...r, section: sectionOf(r) }))

test('normalize strips case, accents and punctuation', () => {
  assert.equal(normalize('St. Marys  Rivér!'), 'st marys river')
  assert.equal(normalize(null), '')
})

test('an empty search lists all 42 presets', () => {
  assert.equal(ROUTES.length, 42)
  assert.equal(filterRoutes(ROUTES).length, 42)
})

test('search matches every word across name, county and section, in any order', () => {
  const hits = filterRoutes(ROUTES, { query: 'marys st' })
  assert.ok(hits.length >= 2)
  assert.ok(hits.every(r => /marys/i.test(r.name) || /marys/i.test(r.section ?? '')))
  assert.ok(filterRoutes(ROUTES, { query: 'clay' }).every(r => r.county === 'Clay' || /clay/i.test(r.name)))
  assert.equal(filterRoutes(ROUTES, { query: 'zzzz' }).length, 0)
})

test('tidal and freshwater filters split the list exactly', () => {
  const tidal = filterRoutes(ROUTES, { water: 'tidal' })
  const fresh = filterRoutes(ROUTES, { water: 'fresh' })
  assert.equal(tidal.length + fresh.length, ROUTES.length)
  assert.ok(fresh.length > 0 && fresh.every(r => r.tidal === false))
  assert.ok(tidal.every(r => r.tidal !== false))
})

test('county and section filters combine with search', () => {
  const duval = filterRoutes(ROUTES, { county: 'Duval' })
  assert.ok(duval.length > 0 && duval.every(r => r.county === 'Duval'))
  const section = duval[0].section
  assert.ok(filterRoutes(ROUTES, { county: 'Duval', section }).every(r => r.section === section))
  assert.equal(filterRoutes(ROUTES, { county: 'Duval', water: 'fresh', query: 'amelia' }).length, 0)
})

test('pickIds keeps stored order and drops ids that are gone', () => {
  assert.deepEqual(pickIds(['amelia', 'gone', 'guana'], ROUTES).map(r => r.id), ['amelia', 'guana'].filter(id => ROUTES.some(r => r.id === id)))
})

test('groupByCounty keeps first-seen order', () => {
  const groups = groupByCounty([{ id: 'a', county: 'X' }, { id: 'b', county: 'Y' }, { id: 'c', county: 'X' }, { id: 'custom' }])
  assert.deepEqual(groups.map(g => [g.county, g.routes.map(r => r.id)]), [['X', ['a', 'c']], ['Y', ['b']], ['Your routes', ['custom']]])
})
