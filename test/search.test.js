import { test } from 'node:test'
import assert from 'node:assert/strict'
import { searchResults, searchKind, byUpcoming, isUpcoming } from '../lib/rd.js'

const T = '2026-11-30'
let n = 0
const row = (extra) => ({ id: String(++n), status: 'pending', title: 'Para 500', ...extra })
const own = (due, extra = {}) => row({ source: 'manual', type: 'task', due_date: due, ...extra })
const pv = (due, extra = {}) => row({ source: 'sheet', type: 'pv_lot', product_name: 'Para 500 PV1', due_date: due, sheet_path: 'Tablets › Tab', ...extra })
const rdLine = (due) => row({ source: 'sheet', type: 'production', product_name: 'Para 500', due_date: due, sheet_path: 'R&D line › Mix' })
const prod = (due) => row({ source: 'sheet', type: 'production', product_name: 'Para 500', due_date: due, sheet_path: 'Line 2 › Tab' })
const dates = r => r.items.map(x => x.due_date)

test('searchKind: every row in exactly one bucket', () => {
  assert.equal(searchKind(own(T)), 'mine')
  assert.equal(searchKind(pv(T)), 'rd')
  assert.equal(searchKind(rdLine(T)), 'rd')
  assert.equal(searchKind(prod(T)), 'prod')
})

test('isUpcoming: today and later, undated counts as upcoming', () => {
  assert.equal(isUpcoming(own(T), T), true)
  assert.equal(isUpcoming(own('2026-12-01'), T), true)
  assert.equal(isUpcoming(own(null), T), true)
  assert.equal(isUpcoming(own('2026-11-29'), T), false)
})

test('byUpcoming: soonest upcoming first, undated after them, then past newest first', () => {
  const list = [own('2026-11-10'), own('2026-12-20'), own(null), own(T), own('2026-11-29'), own('2026-12-01')]
  assert.deepEqual(list.sort(byUpcoming(T)).map(x => x.due_date),
    [T, '2026-12-01', '2026-12-20', null, '2026-11-29', '2026-11-10'])
})

const data = () => [own('2026-12-05'), own('2026-11-01'), pv('2026-12-02'), pv('2026-11-20'), rdLine('2026-12-10'), prod('2026-12-01'), prod('2026-11-25'),
  own('2026-12-03', { title: 'Order HPLC columns' })]

test('searchResults: text match, upcoming-first order, counts per kind', () => {
  const r = searchResults(data(), 'para', { today: T })
  assert.equal(r.total, 7)
  assert.deepEqual(dates(r), ['2026-12-01', '2026-12-02', '2026-12-05', '2026-12-10', '2026-11-25', '2026-11-20', '2026-11-01'])
  assert.deepEqual(r.counts, { mine: 2, rd: 3, prod: 2 })
})

test('searchResults: kind chip filters items but counts stay for every chip', () => {
  const r = searchResults(data(), 'para', { kind: 'rd', today: T })
  assert.deepEqual(dates(r), ['2026-12-02', '2026-12-10', '2026-11-20'])
  assert.deepEqual(r.counts, { mine: 2, rd: 3, prod: 2 })
})

test('searchResults: time filter narrows items and counts', () => {
  const up = searchResults(data(), 'para', { when: 'upcoming', today: T })
  assert.deepEqual(dates(up), ['2026-12-01', '2026-12-02', '2026-12-05', '2026-12-10'])
  assert.deepEqual(up.counts, { mine: 1, rd: 2, prod: 1 })
  const past = searchResults(data(), 'para', { when: 'past', kind: 'mine', today: T })
  assert.deepEqual(dates(past), ['2026-11-01'])
})

test('searchResults: empty query gives nothing', () => {
  const r = searchResults(data(), '   ', { today: T })
  assert.equal(r.items.length, 0)
  assert.deepEqual(r.counts, { mine: 0, rd: 0, prod: 0 })
})
