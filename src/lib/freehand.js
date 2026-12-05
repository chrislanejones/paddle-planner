// Thins a finger-drawn line down to the points that matter (Douglas–Peucker, in screen pixels). A point stays only if
// dropping it would move the line more than `tolerance` pixels, so straight runs collapse to their ends and the tight
// bends of a marsh creek keep their detail. Returns the indexes of the kept points, first and last always included.
export function simplifyStroke(pts, tolerance = 4) {
  if (pts.length < 3) return pts.map((_, i) => i)
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    let worst = 0, at = -1
    for (let i = a + 1; i < b; i++) {
      const d = distanceToSegment(pts[i], pts[a], pts[b])
      if (d > worst) { worst = d; at = i }
    }
    if (worst > tolerance) {
      keep[at] = 1
      stack.push([a, at], [at, b])
    }
  }
  const out = []
  keep.forEach((k, i) => { if (k) out.push(i) })
  return out
}

function distanceToSegment([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}
