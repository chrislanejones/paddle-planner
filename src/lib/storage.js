export const storage = {
  get(key) {
    try { return JSON.parse(localStorage.getItem(key)) } catch { return null }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
      return true
    } catch { return false }
  },
  remove(key) {
    try {
      localStorage.removeItem(key)
      return true
    } catch { return false }
  },
}

export function savedRoute() {
  const route = storage.get('pp_custom_route')
  if (!Array.isArray(route?.pts) || route.pts.length < 2) return null
  if (!route.pts.every(point => Array.isArray(point) && point.length === 2 &&
    point.every(Number.isFinite) && Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180)) return null
  return { id: 'custom', name: 'My route', pts: route.pts }
}

// Favorite and recently viewed routes: lists of route ids, newest recent first.
export const FAVORITES_KEY = 'pp_favorites'
export const RECENT_KEY = 'pp_recent_routes'
const idList = key => {
  const value = storage.get(key)
  return Array.isArray(value) ? value.filter(id => typeof id === 'string') : []
}
export const favoriteIds = () => idList(FAVORITES_KEY)
export function toggleFavorite(id) {
  const list = favoriteIds()
  const next = list.includes(id) ? list.filter(x => x !== id) : [...list, id]
  storage.set(FAVORITES_KEY, next)
  return next
}
export const recentIds = () => idList(RECENT_KEY)
export function pushRecent(id, max = 6) {
  const next = [id, ...recentIds().filter(x => x !== id)].slice(0, max)
  storage.set(RECENT_KEY, next)
  return next
}
