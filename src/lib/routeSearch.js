// Route search and filters for the route picker. Pure, so the matching rules are tested, not guessed.

// Lowercase, accents stripped, punctuation turned into spaces: "St. Marys" matches "st marys" and "stmarys" does not
// need to. Each word of the query must appear somewhere in the name, county or section.
export const normalize = text => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export const isFresh = route => route.tidal === false

export function filterRoutes(routes, { query = '', water = 'all', county = '', section = '' } = {}) {
  const words = normalize(query).split(' ').filter(Boolean)
  return routes.filter(route => {
    if (water === 'tidal' && isFresh(route)) return false
    if (water === 'fresh' && !isFresh(route)) return false
    if (county && route.county !== county) return false
    if (section && route.section !== section) return false
    if (!words.length) return true
    const haystack = normalize(`${route.name} ${route.county ?? ''} ${route.section ?? ''} ${isFresh(route) ? 'freshwater river' : 'tidal'}`)
    return words.every(word => haystack.includes(word))
  })
}

// Keeps a stored list of ids in that order, dropping ids that no longer name a route.
export const pickIds = (ids, routes) => ids.map(id => routes.find(r => r.id === id)).filter(Boolean)

// Routes grouped by county, in the order counties first appear.
export function groupByCounty(routes) {
  const groups = new Map()
  for (const route of routes) {
    const key = route.county ?? 'Your routes'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(route)
  }
  return [...groups].map(([county, list]) => ({ county, routes: list }))
}
