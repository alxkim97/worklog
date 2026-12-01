import { test } from 'node:test'
import assert from 'node:assert/strict'

// A tiny localStorage for the change log (marks.js reads it).
const store = new Map()
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
const at = new Date().toISOString()
store.set('wl_plan_changes', JSON.stringify([
  { id: 'live1', kind: 'added', name: "Lebrex 200 10x10's (03) PV2", lot: '03', to: '2026-12-10', at },
  { id: 'gone1', kind: 'added', name: "Lebrex 200 10x10's", lot: null, to: '2026-12-03', at }, // the row was retired by a sync
  { id: 'gone2', kind: 'moved', name: "Lebrex 200 10x10's", lot: null, from: '2026-12-01', to: '2026-12-03', at },
  { id: 'retired', kind: 'moved', name: 'Retired row', lot: null, from: '2026-12-01', to: '2026-12-03', at },
]))
const { liveMarks, resetMarks } = await import('../src/marks.js')

test('liveMarks drops marks whose row is no longer in the plan (2.12.1)', () => {
  resetMarks()
  const tasks = [{ id: 'live1' }, { id: 'retired', sheet_removed_at: '2026-11-30T00:00:00Z' }]
  assert.deepEqual(liveMarks(tasks).map(c => c.id), ['live1'])
  // with nothing loaded yet there is nothing to show
  assert.deepEqual(liveMarks([]), [])
  // a row that comes back (id present again) counts again
  assert.deepEqual(liveMarks([{ id: 'gone1' }, { id: 'live1' }]).map(c => c.id).sort(), ['gone1', 'live1'])
})
