import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildDigest, planChangeMessage, reminderMessage, toPlain, dayList, product } from '../lib/messages.js'
import { flexMessage } from '../lib/lineCards.js'
import { pvLots, clashesOn, splitOn } from '../lib/rd.js'

const sheet = o => ({ source: 'sheet', status: 'pending', type: 'production', sheet_path: 'Tablets › Mix', section: 'tablets', ...o })
const own = o => ({ source: 'manual', type: 'task', status: 'pending', ...o })

// LINE rejects a card with any empty or non-string text.
function assertValidFlex(msg) {
  assert.equal(msg.type, 'flex')
  assert.ok(msg.altText && msg.altText.length <= 400)
  const walk = n => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (n && typeof n === 'object') {
      if ((n.type === 'text' && !n.contents) || n.type === 'span') assert.ok(typeof n.text === 'string' && n.text.length > 0, `empty text in ${JSON.stringify(n)}`)
      if (n.type === 'text' && n.contents) assert.ok(n.contents.length > 0, 'text with no spans')
      Object.values(n).forEach(walk)
    }
  }
  walk(msg.contents)
  assert.ok(JSON.stringify(msg).length < 28000)
}

// The live plan on 27 Nov 2026 (R&D part), plus production that must never show.
const bano = (d, o = {}) => sheet({ id: `b${d}`, type: 'pv_lot', product_name: 'BANOCINORAL 50x1g (04) PV1', lot_number: '04', step: 'Fill Liquid', section: 'liquid', sheet_path: 'Fill Liquid · line 2', due_date: d, ...o })
const lebrex = (d, step, section = 'tablets') => sheet({ id: `l${d}`, type: 'pv_lot', product_name: "Lebrex 200 10x10's (03) PV2", lot_number: '03', step, section, due_date: d })
const live = [
  bano('2026-12-02'), bano('2026-12-03'),
  bano('2026-12-04', { product_name: 'BANOCINORAL 50x1g (04) PV1/Cal เครื่องชั่ง' }),
  bano('2026-12-08'), bano('2026-12-09'),
  lebrex('2026-12-08', null, 'disp'), lebrex('2026-12-09', 'Mix'),
  lebrex('2026-12-10', 'Capsule'), lebrex('2026-12-11', 'Capsule'), lebrex('2026-12-14', 'Capsule'),
  sheet({ id: 'p1', product_name: 'MASAGA SSS 100x25 g (279)/clean/Cal เครื่องชั่ง', step: 'Fill Cream', section: 'cream', due_date: '2026-12-04' }),
  sheet({ id: 'p2', product_name: 'P-400 50x10\'s (C) (58)', step: 'Coat', due_date: '2026-12-08' }),
]

test('dayList and product names', () => {
  assert.equal(dayList(['2026-12-09', '2026-12-08']), 'Tue 8, Wed 9 Dec')
  assert.equal(dayList(['2026-12-04']), 'Fri 4 Dec')
  assert.equal(dayList(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14']), 'Tue 8 – Fri 11, Mon 14 Dec')
  assert.equal(dayList(['2026-12-30', '2026-12-31', '2027-01-01']), 'Wed 30 Dec – Fri 1 Jan 2027')
  assert.equal(dayList(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-04']), 'Mon 30 Nov – Wed 2, Fri 4 Dec')
  assert.deepEqual(product("Lebrex 200 10x10's (03) PV2"), { name: "Lebrex 200 10x10's", pv: 'PV2' })
})

test('Fri 4 Dec digest: one PV step, the sheet note small, production left out', () => {
  const m = buildDigest(live, '2026-12-04')
  assert.equal(m.title, 'Today · Fri 4 Dec')
  assert.equal(m.subtitle, '1 PV step')
  const [r] = m.sections[0].rows
  assert.deepEqual({ name: r.name, pv: r.pv, step: r.step, lot: r.lot, small: r.small },
    { name: 'BANOCINORAL 50x1g', pv: 'PV1', step: 'Fill Liquid', lot: '04', small: 'Cal เครื่องชั่ง first' })
  assert.equal(m.alt, 'Today: BANOCINORAL PV1 Fill Liquid · Lot 04')
  assert.ok(!JSON.stringify(m).includes('MASAGA'))
  assertValidFlex(flexMessage(m))
})

test('Mon 7 Dec: week ahead grouped by lot, split days on one quiet line', () => {
  const m = buildDigest(live, '2026-12-07')
  assert.equal(m.title, 'Week of Mon 7 Dec')
  // 7 Dec 2026 is a company holiday (calendar; the fixture has no sheet row that day)
  assert.equal(m.subtitle, 'Holiday today · วันออกพรรษา · 2 PV lots this week')
  const rows = m.sections.find(s => s.label === 'Week ahead').rows
  const lx = rows.find(r => r.name === "Lebrex 200 10x10's")
  assert.deepEqual(lx.lines, [
    { label: 'Dispensing', now: 'Tue 8 Dec' }, { label: 'Mix', now: 'Wed 9 Dec' }, { label: 'Capsule', now: 'Thu 10, Fri 11 Dec' },
  ])
  assert.deepEqual(rows.find(r => r.name === 'BANOCINORAL 50x1g').lines, [{ label: 'Fill Liquid', now: 'Tue 8, Wed 9 Dec' }])
  assert.deepEqual(rows.at(-1), { text: 'Split days Tue 8, Wed 9 Dec: R&D in more than one room', tone: 'muted' })
  assert.equal(m.alt, 'This week: BANOCINORAL PV1 Fill Liquid · Lebrex 200 PV2 Dispensing → Capsule')
  assertValidFlex(flexMessage(m))
})

test('weekday digest with every kind: R&D line, tasks, meeting, split day, overdue', () => {
  const TUE = '2026-11-24'
  const tasks = [
    bano(TUE, { step: 'Mix', section: 'liquid' }),
    sheet({ id: 3, product_name: 'Hashi syrup 60 mL (01)', lot_number: '01', step: 'Bottle', due_date: TUE, sheet_path: 'Liquid › R&D line › Bottle' }),
    sheet({ id: 4, product_name: 'Ramol 500', step: 'Mix', due_date: TUE }),
    own({ id: 5, title: 'Order HPLC columns', due_date: TUE }),
    own({ id: 6, title: 'R&D weekly sync', type: 'meeting', due_date: TUE }),
    own({ id: 7, title: 'Send COA request', due_date: '2026-11-21' }),
    own({ id: 8, title: 'Done thing', status: 'done', due_date: TUE }),
  ]
  const m = buildDigest(tasks, TUE)
  assert.deepEqual(m.sections.map(s => s.label), ['PV steps', 'R&D line', 'Your tasks', 'Meetings', undefined, 'Overdue'])
  assert.equal(m.sections[1].rows[0].name, 'Hashi syrup 60 mL')
  assert.equal(m.sections[1].rows[0].pv, null)
  assert.deepEqual(m.sections[4].rows[0], { text: 'Split day: Fill Liquid · line 2 + Liquid › R&D line › Bottle', tone: 'muted' })
  assert.equal(m.alt, 'Today: BANOCINORAL PV1 Mix · Lot 04 · R&D line Hashi syrup 60 mL Bottle · Lot 01 · Order HPLC columns · R&D weekly sync · 1 overdue')
  assert.ok(!JSON.stringify(m).includes('Ramol') && !JSON.stringify(m).includes('Done thing'))
  assertValidFlex(flexMessage(m))
  assert.match(toPlain(m).body, /• BANOCINORAL 50x1g · PV1 · Mix · Lot 04/)
})

test('two lots in one room clash; one lot over two rooms is a split day', () => {
  const D = '2027-01-11'
  const proc = (o) => sheet({ type: 'pv_lot', product_name: "Procoxib 120 3x10's (02) PV2", lot_number: '02', due_date: D, ...o })
  const split = [proc({ id: 1, step: 'Mix', sheet_path: 'Mix · line 1' }), proc({ id: 2, step: 'Tab', sheet_path: 'Tab · line 3', product_name: "Procoxib 120 3x10's (02) PV2/Slug" })]
  assert.deepEqual(clashesOn(split, D), [])
  assert.equal(splitOn(split, D).text, 'Split day: Mix · line 1 + Tab · line 3')
  const same = [...split, proc({ id: 3, step: 'Mix', sheet_path: 'Mix · line 1', product_name: 'LEBREX 200 (05) PV1', lot_number: '05' })]
  const c = clashesOn(same, D)
  assert.equal(c.length, 1)
  assert.equal(c[0].room, 'Mix · line 1')
  assert.equal(c[0].tasks.length, 2)
  const m = buildDigest(same, D)
  assert.ok(m.sections.some(s => s.rows.some(r => r.tone === 'warn' && /^⚠ Today: 2 lots in Mix · line 1/.test(r.text))))
  assert.ok(!JSON.stringify(m).includes('Split day'))
})

test('weekend: friendly note, or nothing when switched off', () => {
  const m = buildDigest(live, '2026-11-28')
  assert.equal(m.note, 'Nothing planned for R&D today.')
  assertValidFlex(flexMessage(m))
  assert.equal(buildDigest(live, '2026-11-28', { weekend: false }), null)
  assert.notEqual(buildDigest(live, '2026-11-28').title, buildDigest(live, '2026-11-29').title)
})

test('plan changes: one block per lot, old dates struck through, nothing folded away', () => {
  const pro = (step, from, to) => ({ kind: 'moved', name: "Procoxib 120 3x10's (02) PV2", step, lot: '02', pv: true, section: 'tablets', from, to })
  const ch = [
    pro('Tab', '2026-12-16', '2027-01-13'), pro('Tab', '2026-12-17', '2027-01-14'), pro('Coat', '2026-12-18', '2027-01-15'),
    pro('Blister', '2026-12-21', '2027-01-18'), pro('Blister', '2026-12-22', '2027-01-19'),
    { kind: 'note', name: 'BANOCINORAL 50x1g (04) PV1', step: 'Fill Liquid', lot: '04', pv: true, section: 'liquid', to: '2026-12-04', note: 'Cal เครื่องชั่ง' },
  ]
  const m = planChangeMessage(ch)
  assert.equal(m.subtitle, '2 lots · 5 steps moved · 1 note')
  const [b, p] = m.sections[0].rows // soonest first
  assert.equal(b.name, 'BANOCINORAL 50x1g')
  assert.deepEqual(b.lines, [{ label: 'Fill Liquid', now: 'Fri 4 Dec · Cal เครื่องชั่ง' }])
  assert.equal(p.name, "Procoxib 120 3x10's")
  assert.equal(p.sum, '5 steps pushed ~4 weeks')
  assert.equal(p.lines.length, 3)
  assert.equal(p.lines[0].label, 'Tab')
  assert.equal(p.lines[0].was, 'Wed 16, Thu 17 Dec')
  assert.match(p.lines[0].now, /^Wed 13, Thu 14 Jan/)
  assert.equal(m.alt, 'Plan changed: BANOCINORAL PV1 note on Fri 4 Dec · Procoxib 120 PV2 pushed ~4 weeks to 13–19 Jan')
  assert.ok(!m.note)
  assertValidFlex(flexMessage(m))
  const card = JSON.stringify(flexMessage(m))
  assert.ok(card.includes('line-through'))
})

test('plan changes: new and removed steps get their word', () => {
  const m = planChangeMessage([
    { kind: 'added', name: 'Hashi syrup 60 mL', step: 'Fill Liquid', to: '2026-12-03' },
    { kind: 'removed', name: 'Polycin ointment 10 g PV2', step: 'Bottle', pv: true, from: '2026-11-30' },
  ])
  const lines = m.sections[0].rows.flatMap(r => r.lines)
  assert.deepEqual(lines.map(l => l.tag).sort(), ['new', 'removed'])
  assertValidFlex(flexMessage(m))
})

test('a huge re-plan still fits LINE, and only then says "+N more"', () => {
  const ch = Array.from({ length: 60 }, (_, i) => ({ kind: 'moved', name: `Product ${i} PV1`, step: 'Mix', lot: String(i), pv: true, from: '2026-12-01', to: '2026-12-20' }))
  const msg = flexMessage(planChangeMessage(ch))
  assertValidFlex(msg)
  assert.match(JSON.stringify(msg), /\+\d+ more in WorkLog/)
  assert.doesNotMatch(JSON.stringify(flexMessage(planChangeMessage(ch.slice(0, 3)))), /more in WorkLog/)
})

test('reminder card: the activity when the task is known', () => {
  const m = reminderMessage([{ title: 'PV tomorrow: BANOCINORAL', body: 'Fill Liquid', task: bano('2026-12-02') }])
  assert.equal(m.sections[0].rows[0].name, 'BANOCINORAL 50x1g')
  assert.match(m.sections[0].rows[0].small, /Wed 2 Dec$/)
  assert.equal(m.alt, 'Reminder: BANOCINORAL PV1 Fill Liquid · Lot 04 · Wed 2 Dec')
  assertValidFlex(flexMessage(m))
  assertValidFlex(flexMessage(reminderMessage([{ title: 'Task due', body: 'Your task' }])))
})

test('PV lots: a "/Cal เครื่องชั่ง" row joins its lot', () => {
  const lots = pvLots(live, '2026-11-27')
  const b = lots.filter(l => l.name.startsWith('BANOCINORAL'))
  assert.equal(b.length, 1)
  assert.equal(b[0].steps.length, 5)
})
