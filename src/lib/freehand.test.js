import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simplifyStroke } from './freehand.js'

test('a straight drag collapses to its two ends', () => {
  const line = Array.from({ length: 50 }, (_, i) => [i * 3, 100 + (i % 2) * 0.5])
  assert.deepEqual(simplifyStroke(line), [0, 49])
})

test('a zigzag keeps every corner', () => {
  // Five legs, 60 px each, sampled every 3 px: corners at 0, 20, 40, 60, 80, 100.
  const pts = []
  for (let i = 0; i <= 100; i++) {
    const leg = Math.floor(i / 20), along = i % 20
    pts.push([i * 3, (leg % 2 ? 60 - along * 3 : along * 3)])
  }
  assert.deepEqual(simplifyStroke(pts), [0, 20, 40, 60, 80, 100])
})

test('one or two points come back untouched', () => {
  assert.deepEqual(simplifyStroke([[0, 0]]), [0])
  assert.deepEqual(simplifyStroke([[0, 0], [5, 5]]), [0, 1])
})

test('a tighter tolerance keeps more of a gentle curve', () => {
  const arc = Array.from({ length: 60 }, (_, i) => {
    const a = (i / 59) * Math.PI
    return [200 * Math.cos(a), 200 * Math.sin(a)]
  })
  assert.ok(simplifyStroke(arc, 1).length > simplifyStroke(arc, 8).length)
})
