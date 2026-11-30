import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { parse, need, answer, lotQuery, matchesLot, quickReply, helpCard } from '../lib/orbit.js'
import { flexMessage } from '../lib/lineCards.js'
import { lineSignatureOk } from '../lib/server.js'
import { POST, isAlex } from '../api/orbit.js'

const TODAY = '2026-11-30' // a Monday
const sheet = o => ({ source: 'sheet', status: 'pending', type: 'production', sheet_path: 'Tablets › Mix', section: 'tablets', ...o })
const own = o => ({ source: 'manual', type: 'task', status: 'pending', ...o })
const bano = (d, o = {}) => sheet({ id: `b${d}`, type: 'pv_lot', product_name: 'BANOCINORAL 50x1g (04) PV1', lot_number: '04', step: 'Fill Liquid', section: 'liquid', due_date: d, ...o })
const lebrex = (d, step) => sheet({ id: `l${d}${step}`, type: 'pv_lot', product_name: "Lebrex 200 10x10's (03) PV2", lot_number: '03', step, due_date: d })
const rows = [
  bano('2026-11-26', { step: 'Mix' }), bano('2026-12-02'), bano('2026-12-03'), bano('2026-12-08'),
  lebrex('2026-12-08', 'Dispensing'), lebrex('2026-12-09', 'Mix'), lebrex('2026-12-10', 'Capsule'),
  sheet({ id: 'p1', product_name: 'Paracetamol 500 (04)', lot_number: '04', due_date: '2026-12-01' }),
  own({ id: 'o1', title: 'Write readiness letter', due_date: '2026-11-27' }),
  own({ id: 'o2', title: 'Order standards', due_date: '2026-12-02' }),
  own({ id: 'o3', title: 'Read SOP' }),
]

function assertValidFlex(msg) {
  assert.equal(msg.type, 'flex')
  assert.ok(msg.altText && msg.altText.length <= 400)
  const walk = n => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (n && typeof n === 'object') {
      if ((n.type === 'text' && !n.contents) || n.type === 'span') assert.ok(typeof n.text === 'string' && n.text.length > 0)
      Object.values(n).forEach(walk)
    }
  }
  walk(msg.contents)
}

test('parse: days', () => {
  for (const [s, d] of [
    ['today', TODAY], ["What's on today?", TODAY], ['วันนี้', TODAY], ['tomorrow', '2026-12-01'], ['tmr', '2026-12-01'],
    ['พรุ่งนี้', '2026-12-01'], ['yesterday', '2026-11-29'], ['fri', '2026-12-04'], ['Friday', '2026-12-04'],
    ['mon', TODAY], ['next mon', '2026-12-07'], ['next fri', '2026-12-11'], ['วันศุกร์', '2026-12-04'],
    ['4 dec', '2026-12-04'], ['Dec 4', '2026-12-04'], ['4/12', '2026-12-04'], ['4/12/2026', '2026-12-04'],
    ['2026-12-04', '2026-12-04'], ['2 jan', '2027-01-02'], ['25 nov', '2026-11-25'],
  ]) assert.deepEqual(parse(s, TODAY), { kind: 'day', date: d }, s)
})

test('parse: weeks run Sun → Sat', () => {
  assert.deepEqual(parse('this week', TODAY), { kind: 'week', which: 'this', from: TODAY, to: '2026-12-05' })
  assert.deepEqual(parse('สัปดาห์นี้', TODAY), parse('week', TODAY))
  assert.deepEqual(parse('next week', TODAY), { kind: 'week', which: 'next', from: '2026-12-06', to: '2026-12-12' })
  assert.deepEqual(parse('อาทิตย์หน้า', TODAY), parse('next week', TODAY))
  assert.deepEqual(parse('next week', '2026-12-06'), { kind: 'week', which: 'next', from: '2026-12-13', to: '2026-12-19' })
})

test('parse: the rest', () => {
  assert.equal(parse('help', TODAY).kind, 'help')
  assert.equal(parse('', TODAY).kind, 'help')
  assert.equal(parse('hi', TODAY).kind, 'help')
  assert.equal(parse('PV lots', TODAY).kind, 'lots')
  assert.equal(parse('my tasks', TODAY).kind, 'tasks')
  assert.equal(parse('overdue', TODAY).kind, 'tasks')
  assert.equal(parse('clashes?', TODAY).kind, 'clashes')
  assert.deepEqual(parse("what's next for Banocinoral?", TODAY), { kind: 'lot', q: 'banocinoral' })
  assert.deepEqual(parse('lot 04', TODAY), { kind: 'lot', q: '04' })
  assert.deepEqual(parse('lebrex pv2', TODAY), { kind: 'lot', q: 'lebrex pv2' })
  assert.equal(parse('31 feb', TODAY).kind, 'lot') // not a date
})

test('lot queries', () => {
  assert.deepEqual(lotQuery('lebrex pv2 03'), { name: ['lebrex'], pv: 'pv2', lot: '03' })
  const q = lotQuery('banocinoral 4')
  assert.ok(matchesLot(bano('2026-12-02'), q))
  assert.ok(!matchesLot(bano('2026-12-02'), lotQuery('banocinoral pv2')))
  assert.ok(!matchesLot(lebrex('2026-12-08', 'Mix'), q))
  assert.deepEqual(need({ kind: 'day', date: '2026-12-04' }, TODAY), { range: ['2026-12-04', '2026-12-04'] })
  assert.deepEqual(need({ kind: 'help' }, TODAY), {})
})

test('answers are valid cards', () => {
  for (const s of ['today', 'fri', 'this week', 'next week', 'pv lots', 'tasks', 'clashes', 'banocinoral', 'lot 04', 'nothing-like-this', 'help']) {
    const m = answer(parse(s, TODAY), rows, TODAY)
    assertValidFlex({ ...flexMessage(m), quickReply: quickReply() })
  }
})

test('day card: overdue only on today', () => {
  const m = answer(parse('today', TODAY), rows, TODAY)
  assert.equal(m.title, 'Today · Mon 30 Nov')
  assert.ok(m.sections.some(s => s.label === 'Overdue'))
  const wed = answer(parse('wed', TODAY), rows, TODAY)
  assert.ok(!wed.sections.some(s => s.label === 'Overdue'))
  assert.match(wed.alt, /BANOCINORAL PV1 Fill Liquid/)
  assert.match(wed.alt, /Order standards/)
})

test('week card groups by lot and flags clashes', () => {
  const m = answer(parse('next week', TODAY), rows, TODAY)
  assert.equal(m.title, 'Next week')
  assert.match(m.subtitle, /^Sun 6 Dec – Sat 12 Dec · 2 PV lots/)
  assert.ok(m.sections[0].rows.some(r => r.tone === 'warn'))
  assert.match(m.alt, /⚠ clash Tue/)
})

test("lot card: what's next, done step, production lots after R&D ones", () => {
  const m = answer(parse('banocinoral', TODAY), rows, TODAY)
  assert.equal(m.title, 'BANOCINORAL 50x1g')
  assert.equal(m.subtitle, 'Next Fill Liquid Wed 2 Dec')
  assert.equal(m.sections[0].rows[0].small, 'Done: Mix Thu 26 Nov')
  const l = answer(parse('lot 4', TODAY), rows, TODAY)
  assert.equal(l.sections[0].rows[0].name, 'BANOCINORAL 50x1g')
  assert.equal(l.sections[0].rows[1].name, 'Paracetamol 500')
  const none = answer(parse('zzz', TODAY), rows, TODAY)
  assert.equal(none.title, 'Nothing found')
  assert.equal(none.sections.length, helpCard().sections.length)
})

test('tasks card', () => {
  const m = answer({ kind: 'tasks' }, rows, TODAY)
  assert.deepEqual(m.sections.map(s => s.label), ['Overdue', 'Coming up', 'No date'])
  assert.equal(m.subtitle, '3 open tasks · 1 overdue')
})

test('quick reply has short labels', () => {
  const q = quickReply()
  assert.ok(q.items.length <= 13)
  for (const i of q.items) assert.ok(i.action.label.length <= 20)
})

// ── The webhook: signature + only Alex ──
const SECRET = 'test-channel-secret'
const sign = raw => createHmac('sha256', SECRET).update(raw).digest('base64')

test('LINE signature check', () => {
  const raw = Buffer.from('{"events":[]}')
  assert.ok(lineSignatureOk(raw, sign(raw), SECRET))
  assert.ok(!lineSignatureOk(raw, sign(Buffer.from('{"events":[1]}')), SECRET))
  assert.ok(!lineSignatureOk(raw, '', SECRET))
  assert.ok(!lineSignatureOk(raw, sign(raw), ''))
  assert.ok(!lineSignatureOk(raw, 'not base64 at all', SECRET))
})

test('only Alex’s own text messages are answered', () => {
  const ev = { type: 'message', replyToken: 'r', message: { type: 'text', text: 'today' }, source: { type: 'user', userId: 'Ualex' } }
  assert.ok(isAlex(ev, 'Ualex'))
  assert.ok(!isAlex({ ...ev, source: { type: 'user', userId: 'Ucoworker' } }, 'Ualex'))
  assert.ok(!isAlex({ ...ev, source: { type: 'group', groupId: 'G', userId: 'Ualex' } }, 'Ualex'))
  assert.ok(!isAlex({ ...ev, message: { type: 'sticker' } }, 'Ualex'))
  assert.ok(!isAlex({ ...ev, type: 'follow' }, 'Ualex'))
  assert.ok(!isAlex(ev, ''))
})

// Signed over the exact bytes, with Thai and odd spacing, as LINE sends them.
function call(body, sig) {
  const raw = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))
  const req = new Request('https://worklog-mauve.vercel.app/api/orbit', { method: 'POST', headers: { 'x-line-signature': sig ?? sign(raw) }, body: raw })
  return POST(req).then(r => r.status)
}

test('webhook: verify call, strangers, bad signatures', async () => {
  const env = { ...process.env }
  const realFetch = globalThis.fetch
  let fetched = 0
  globalThis.fetch = async () => { fetched++; return { ok: true, json: async () => ({}) } }
  Object.assign(process.env, { LINE_CHANNEL_SECRET: SECRET, LINE_USER_ID: 'Ualex', LINE_CHANNEL_TOKEN: 't' })
  try {
    assert.equal(await call({ destination: 'x', events: [] }), 200) // LINE's "Verify" button
    assert.equal(await call('{"destination":"x",  "events":[] , "note":"วันนี้"}'), 200) // raw bytes, not re-serialised
    const stranger = { type: 'message', replyToken: 'r', message: { type: 'text', text: 'today' }, source: { type: 'user', userId: 'Ucoworker' } }
    assert.equal(await call({ events: [stranger] }), 200)
    assert.equal(fetched, 0) // no reply, no database
    assert.equal(await call({ events: [] }, 'bad'), 401)
    delete process.env.LINE_CHANNEL_SECRET
    assert.equal(await call({ events: [] }), 401)
  } finally {
    globalThis.fetch = realFetch
    for (const k of ['LINE_CHANNEL_SECRET', 'LINE_USER_ID', 'LINE_CHANNEL_TOKEN']) { if (k in env) process.env[k] = env[k]; else delete process.env[k] }
  }
})
