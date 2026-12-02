import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { parse, need, answer, lotQuery, matchesLot, quickReply, helpCard } from '../lib/orbit.js'
import { flexMessage } from '../lib/lineCards.js'
import { lineSignatureOk } from '../lib/server.js'
import { POST, isAlex, isStranger, eventText, STRANGER_REPLY } from '../api/orbit.js'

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
    ['2026-12-04', '2026-12-04'], ['tue 8 dec', '2026-12-08'], ['Friday 4/12', '2026-12-04'], ['2 jan', '2027-01-02'], ['25 nov', '2026-11-25'],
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
  for (const s of ['today', 'fri', 'this week', 'next week', 'week 2026-12-20', 'pv lots', 'tasks', 'clashes', 'banocinoral', 'lot 04', 'nothing-like-this', 'help', 'more']) {
    const intent = parse(s, TODAY)
    const m = answer(intent, rows, TODAY)
    assertValidFlex({ ...flexMessage(m), quickReply: quickReply(intent, TODAY, m) })
  }
})

test('day card: overdue only on today', () => {
  const m = answer(parse('today', TODAY), rows, TODAY)
  assert.equal(m.eyebrow, 'Today')
  assert.equal(m.title, 'Mon 30 Nov')
  assert.match(m.alt, /^Today: /)
  assert.ok(m.sections.some(s => s.label === 'Overdue'))
  const wed = answer(parse('wed', TODAY), rows, TODAY)
  assert.ok(!wed.sections.some(s => s.label === 'Overdue'))
  assert.match(wed.alt, /BANOCINORAL PV1 Fill Liquid/)
  assert.match(wed.alt, /Order standards/)
})

test('week card groups by lot and flags clashes (two lots in one room)', () => {
  const m = answer(parse('next week', TODAY), rows, TODAY)
  assert.equal(m.eyebrow, 'Next week')
  assert.equal(m.title, '6 – 12 Dec')
  assert.match(m.subtitle, /^2 PV lots/)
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

test('quick reply: Pick a date, then what follows from the answer', () => {
  assert.deepEqual(quickReply().items.map(i => i.action.label), ['Pick a date'])
  const wed = parse('wed', TODAY)
  const q = quickReply(wed, TODAY, answer(wed, rows, TODAY))
  assert.ok(q.items.length <= 13)
  for (const i of q.items) assert.ok(i.action.label.length <= 20)
  // the lots on that day; a tap asks for that lot
  assert.deepEqual(q.items.map(i => i.action.label), ['Pick a date', 'BANOCINORAL PV1'])
  assert.equal(q.items[1].action.text, 'BANOCINORAL PV1 04')
  assert.equal(parse(q.items[1].action.text, TODAY).kind, 'lot')
  // a week: its busy days, as day postbacks
  const nw = parse('next week', TODAY)
  const w = quickReply(nw, TODAY, answer(nw, rows, TODAY))
  assert.deepEqual(w.items.slice(1).map(i => i.action.label), ['Tue 8', 'Wed 9', 'Thu 10'])
  assert.equal(w.items[1].action.data, 'day=2026-12-08')
})

test('quick reply: Pick a date opens Orbit’s calendar on the month shown, with icons', () => {
  const item = quickReply({ kind: 'day', date: '2027-01-04' }, TODAY).items.find(i => i.action.label === 'Pick a date')
  assert.equal(item.action.type, 'postback')
  assert.equal(item.action.data, 'month=2027-01')
  assert.equal(item.action.displayText, 'Pick a date')
  assert.equal(item.imageUrl, 'https://worklog-mauve.vercel.app/orbit/q-calendar.png')
  assert.equal(quickReply({ kind: 'tasks' }, TODAY).items[0].action.data, 'month=2026-11')
  assert.equal(quickReply().items[0].action.data, 'cal')
  assert.equal(eventText({ type: 'postback', postback: { data: 'cal' } }), 'calendar')
  // every icon named in the strip is one that exists
  for (const s of ['today', 'next week', 'pv lots', 'banocinoral', 'tasks', 'clashes', 'pick a date']) {
    const intent = parse(s, TODAY)
    for (const i of quickReply(intent, TODAY, answer(intent, rows, TODAY)).items) {
      if (i.imageUrl) assert.match(i.imageUrl, /^https:\/\/worklog-mauve\.vercel\.app\/orbit\/q-[a-z]+\.png$/)
    }
  }
})

test('calendar: parse, month grid, today / dots / holidays, ◀ / ▶ months', () => {
  for (const s of ['pick a date', 'calendar', 'cal', 'ปฏิทิน', 'this month', 'nov']) assert.deepEqual(parse(s, TODAY), { kind: 'cal', month: '2026-11' }, s)
  assert.deepEqual(parse('dec', TODAY), { kind: 'cal', month: '2026-12' })
  assert.deepEqual(parse('next month', TODAY), { kind: 'cal', month: '2026-12' })
  assert.deepEqual(parse('january', TODAY), { kind: 'cal', month: '2027-01' })
  assert.deepEqual(parse('march 2026', TODAY), { kind: 'cal', month: '2026-03' })
  assert.deepEqual(parse('month 2027-02', TODAY), { kind: 'cal', month: '2027-02' })
  assert.equal(parse('month 2027-13', TODAY).kind, 'lot')
  assert.equal(parse('decor', TODAY).kind, 'lot')
  assert.equal(eventText({ type: 'postback', postback: { data: 'month=2027-01' } }), 'month 2027-01')
  assert.deepEqual(need({ kind: 'cal', month: '2026-12' }, TODAY), { range: ['2026-12-01', '2026-12-31'] })

  const m = answer(parse('dec', TODAY), rows, TODAY)
  assert.equal(m.title, 'December 2026')
  assert.ok(m.noPick)
  const weeks = m.sections[0].rows[0].month.weeks
  assert.ok(weeks.every(w => w.length === 7))
  const cells = weeks.flat()
  assert.equal(cells.filter(Boolean).length, 31)
  assert.equal(cells.findIndex(Boolean), 2) // 1 Dec 2026 is a Tuesday
  const day = n => cells.find(c => c?.n === n)
  assert.ok(day(2).dot && day(8).dot && !day(7).dot)
  assert.ok(day(7).hol && day(31).hol && !day(10).hol) // company calendar
  assert.match(m.note, /^Holidays: 7 วันออกพรรษา · 31 วันสิ้นปี$/)
  assert.ok(day(6).weekend)
  assert.deepEqual(m.nav.map(n => n.data), ['month=2026-11', 'month=2027-01'])
  assert.deepEqual(m.nav.map(n => n.label), ['◀ Nov', 'Jan ▶'])
  const nov = answer(parse('cal', TODAY), rows, TODAY)
  assert.ok(nov.sections[0].rows[0].month.weeks.flat().find(c => c?.d === TODAY).today)

  const flex = flexMessage(m)
  assertValidFlex(flex)
  assert.ok(JSON.stringify(flex).length < 26000)
  const taps = []
  const walk = n => { if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === 'object') { if (n.action?.data?.startsWith('day=')) taps.push(n.action); Object.values(n).forEach(walk) } }
  walk(flex.contents)
  assert.equal(taps.length, 31)
  assert.equal(taps[3].data, 'day=2026-12-04')
  assert.equal(taps[3].displayText, 'Fri 4 Dec')
  assert.deepEqual(parse(eventText({ type: 'postback', postback: { data: taps[3].data } }), TODAY), { kind: 'day', date: '2026-12-04' })
  assert.ok(!quickReply(parse('dec', TODAY), TODAY, m).items.some(i => i.action.label === 'Pick a date'))
})

test('day card: ◀ / ▶ in the card footer are day postbacks', () => {
  const m = answer(parse('fri', TODAY), rows, TODAY)
  assert.deepEqual(m.nav.map(n => n.label), ['◀ Thu 3', 'Sat 5 ▶'])
  assert.deepEqual(m.nav.map(n => n.data), ['day=2026-12-03', 'day=2026-12-05'])
  const pills = flexMessage(m).contents.footer.contents.filter(c => c.action?.type === 'postback')
  assert.equal(pills.length, 2)
  assert.equal(pills[0].action.displayText, 'Thu 3 Dec')
  // month edge
  assert.equal(answer(parse('1 dec', TODAY), rows, TODAY).nav[0].data, 'day=2026-11-30')
  assert.ok(!answer(parse('tasks', TODAY), rows, TODAY).nav)
})

test('week card: ◀ / ▶ go a week at a time and come back as "week <date>"', () => {
  const m = answer(parse('next week', TODAY), rows, TODAY)
  assert.deepEqual(m.nav.map(n => n.data), ['week=2026-11-29', 'week=2026-12-13'])
  assert.equal(eventText({ type: 'postback', postback: { data: 'week=2026-12-13' } }), 'week 2026-12-13')
  assert.deepEqual(parse('week 2026-12-13', TODAY), { kind: 'week', which: 'at', from: '2026-12-13', to: '2026-12-19' })
  assert.deepEqual(parse('week 2026-12-09', TODAY), parse('next week', TODAY))
  assert.deepEqual(parse('week 2026-11-29', TODAY), parse('this week', TODAY))
  const at = answer(parse('week 2026-12-13', TODAY), rows, TODAY)
  assert.equal(at.eyebrow, 'Week')
  assert.equal(at.title, '13 – 19 Dec')
  assert.equal(answer(parse('week 2026-12-27', TODAY), rows, TODAY).title, '27 Dec – 2 Jan 2027')
})

test('more: the rest of the menu as icon tiles, Tomorrow first (Calendar is on the panel)', () => {
  assert.equal(parse('more', TODAY).kind, 'more')
  const m = answer(parse('more', TODAY), rows, TODAY)
  assert.deepEqual(m.sections[0].rows.map(r => r.button.label), ['Tomorrow', 'Products', 'Your tasks', 'Clashes', 'Yesterday', 'Help'])
  const flex = flexMessage(m)
  assertValidFlex(flex)
  const s = JSON.stringify(flex)
  assert.ok(!s.includes('"type":"datetimepicker"'))
  assert.equal(s.match(/"type":"image"/g).length, 6)
  assert.ok(s.includes('https://worklog-mauve.vercel.app/orbit/i-tomorrow.png'))
})

test('pv lots: one swipe card per lot, with a step bar and an All steps button', () => {
  const m = answer(parse('pv lots', TODAY), rows, TODAY)
  const flex = flexMessage(m)
  assert.equal(flex.contents.type, 'carousel')
  assert.equal(flex.contents.contents.length, m.cards.length)
  assert.ok(JSON.stringify(flex).length < 50000)
  const bano = m.cards.find(c => c.title === 'BANOCINORAL 50x1g')
  assert.equal(bano.eyebrow, 'PV1 · Lot 04')
  assert.equal(parse(bano.nav[0].text, TODAY).kind, 'lot')
  assert.ok(bano.sections[0].rows[0].bar.total >= 1)
  assertValidFlex(flex)
})

// ── Products menu ──
const prodRows = [
  ...rows,
  sheet({ id: 'm1', product_name: 'Hashi kare salt 30x1.7g (08)#2', due_date: '2026-12-01' }),
  sheet({ id: 'm2', product_name: 'Hashi kare salt 30x1.7g (09)#1', due_date: '2026-12-05' }),
  sheet({ id: 'm3', product_name: 'Contac Pain 30g(02), MASAGA cream 12x30 g', due_date: '2026-12-02' }),
  sheet({ id: 'm4', product_name: "Clovin cream 12x5g (04", due_date: '2026-12-03' }),
  sheet({ id: 'm5', product_name: 'Cleanroom **', due_date: '2026-12-03' }),
  sheet({ id: 'm6', product_name: "Lebrex 200 10x10's (02) PV2", type: 'pv_lot', lot_number: '02', due_date: '2026-09-01' }),
]

test('parse: products menu and its filters', () => {
  assert.deepEqual(parse('products', TODAY), { kind: 'products', filter: 'all', q: '' })
  assert.deepEqual(parse('Products', TODAY), { kind: 'products', filter: 'all', q: '' })
  assert.deepEqual(parse('products pv', TODAY), { kind: 'products', filter: 'pv', q: '' })
  assert.deepEqual(parse('products regular', TODAY), { kind: 'products', filter: 'regular', q: '' })
  assert.deepEqual(parse('products cream', TODAY), { kind: 'products', filter: 'all', q: 'cream' })
  assert.deepEqual(need({ kind: 'products' }, TODAY), { products: ['2026-09-01', '2027-08-27'] })
})

test('products card: PV apart from regular, names cleaned, one button each', () => {
  const m = answer(parse('products', TODAY), prodRows, TODAY)
  assert.deepEqual(m.sections.map(s => s.label), ['PV · running or coming up', 'Regular'])
  const names = s => m.sections[s].rows.map(r => r.button.text)
  assert.deepEqual(names(0), ['BANOCINORAL', 'Lebrex 200'])
  assert.ok(names(1).includes('Hashi kare salt') && names(1).includes('Contac Pain') && names(1).includes('MASAGA cream') && names(1).includes('Clovin cream'))
  assert.equal(names(1).filter(n => n === 'Hashi kare salt').length, 1) // lots and "#2" collapse into one
  assert.ok(!names(1).some(n => /clean/i.test(n)))
  assert.ok(!names(1).includes('BANOCINORAL')) // a PV product is not repeated under regular
  assert.deepEqual(names(1), [...names(1)].sort((a, b) => a.localeCompare(b)))
  for (const r of m.sections.flatMap(s => s.rows)) assert.ok(r.button.label.length <= 20)
  assert.match(m.title, /^\d+ products$/)
  assert.match(m.subtitle, /^2 PV · \d+ regular · tap one/)
  assert.ok(m.sections[0].rows.every(r => r.button.dark) && !m.sections[1].rows.some(r => r.button.dark))
  assertValidFlex(flexMessage(m))
  // tiles: boxes that send the product's name
  const f = JSON.stringify(flexMessage(m).contents.body)
  assert.ok(f.includes('"text":"Clovin cream"') && f.includes('"type":"message"'))
})

test('products card: filters', () => {
  const pv = answer(parse('products pv', TODAY), prodRows, TODAY)
  assert.deepEqual(pv.sections.map(s => s.label), ['PV · running or coming up'])
  const reg = answer(parse('products regular', TODAY), prodRows, TODAY)
  assert.deepEqual(reg.sections.map(s => s.label), ['Regular'])
  const cream = answer(parse('products cream', TODAY), prodRows, TODAY)
  assert.deepEqual(cream.sections.flatMap(s => s.rows.map(r => r.button.text)), ['Clovin cream', 'MASAGA cream'])
  const none = answer(parse('products zzzz', TODAY), prodRows, TODAY)
  assert.equal(none.sections.length, 0)
  assert.match(none.note, /No product matches "zzzz"/)
  assertValidFlex(flexMessage(none))
})

test('products card: the filters sit in the card, minus the one shown', () => {
  const all = answer(parse('products', TODAY), prodRows, TODAY)
  assert.deepEqual(all.nav.map(n => n.text), ['products pv', 'products regular'])
  assert.deepEqual(answer(parse('products pv', TODAY), prodRows, TODAY).nav.map(n => n.text), ['products regular', 'products'])
})

test('a product button’s text finds that product (pack sizes and apostrophes dropped)', () => {
  const m = answer(parse("lebrex 200 10x10's", TODAY), prodRows, TODAY)
  assert.notEqual(m.title, 'Nothing found')
  assert.ok(m.sections[0].rows.every(r => r.name === "Lebrex 200 10x10's")) // both Lebrex lots, no other product
  assert.deepEqual(lotQuery("Lebrex 200 10x10's"), { name: ['lebrex', '200'], pv: null, lot: null })
  assert.deepEqual(lotQuery('p-400 500\'s').name, ['p-400'])
  // a number beside a name: strength (200), lot (04) or either (90 / 4)
  assert.deepEqual(lotQuery('lebrex 200'), { name: ['lebrex', '200'], pv: null, lot: null })
  assert.deepEqual(lotQuery('banocinoral 04'), { name: ['banocinoral'], pv: null, lot: '04' })
  assert.deepEqual(lotQuery('04'), { name: [], pv: null, lot: '04' })
  const procoxib = { product_name: 'Procoxib 90 (02) PV2', lot_number: '02', source: 'sheet' }
  assert.ok(matchesLot(procoxib, lotQuery('procoxib 90')))
  assert.ok(matchesLot(procoxib, lotQuery('procoxib 2')))
  assert.ok(!matchesLot(procoxib, lotQuery('procoxib 5')))
  assert.equal(answer(parse('BANOCINORAL', TODAY), prodRows, TODAY).title, 'BANOCINORAL 50x1g')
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

test('postbacks from Alex: Pick a date and Prev / Next day', () => {
  const pb = (data, params) => ({ type: 'postback', replyToken: 'r', postback: { data, ...(params && { params }) }, source: { type: 'user', userId: 'Ualex' } })
  assert.equal(eventText(pb('pick', { date: '2026-12-15' })), '2026-12-15')
  assert.equal(eventText(pb('day=2026-12-03')), '2026-12-03')
  assert.equal(eventText(pb('pick')), null) // no date came back
  assert.equal(eventText(pb('pick', { date: 'tomorrow' })), null)
  assert.equal(eventText(pb('something=else')), null)
  assert.equal(eventText({ type: 'message', message: { type: 'text', text: 'today' } }), 'today')
  assert.ok(isAlex(pb('pick', { date: '2026-12-15' }), 'Ualex'))
  assert.ok(isAlex(pb('day=2026-12-03'), 'Ualex'))
  assert.ok(!isAlex(pb('pick'), 'Ualex'))
  assert.ok(!isAlex({ ...pb('pick', { date: '2026-12-15' }), source: { type: 'user', userId: 'Ucoworker' } }, 'Ualex'))
  assert.ok(!isAlex({ ...pb('pick', { date: '2026-12-15' }), source: { type: 'group', groupId: 'G', userId: 'Ualex' } }, 'Ualex'))
  // a picked date asks for that day's card, as typing it would
  assert.deepEqual(parse(eventText(pb('pick', { date: '2026-12-15' })), TODAY), { kind: 'day', date: '2026-12-15' })
})

test('strangers writing 1-to-1 get one fixed line; groups, follows and Alex do not', () => {
  const msg = (userId, type = 'user') => ({ type: 'message', replyToken: 'r', message: { type: 'text', text: 'hi' }, source: { type, userId } })
  assert.ok(isStranger(msg('Ucoworker'), 'Ualex'))
  assert.ok(isStranger({ ...msg('Ucoworker'), message: { type: 'sticker' } }, 'Ualex'))
  assert.ok(!isStranger(msg('Ualex'), 'Ualex'))
  assert.ok(!isStranger(msg('Ucoworker', 'group'), 'Ualex'))
  assert.ok(!isStranger({ ...msg('Ucoworker'), type: 'follow' }, 'Ualex'))
  assert.ok(!isStranger({ ...msg('Ucoworker'), replyToken: undefined }, 'Ualex'))
  assert.ok(!isStranger(msg('Ucoworker'), '')) // no owner configured: answer nobody
  assert.match(STRANGER_REPLY, /doesn't take messages/)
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
    assert.equal(fetched, 1) // one fixed line back to the stranger; no database
    const sent = []
    globalThis.fetch = async (url, init) => { sent.push({ url: String(url), body: JSON.parse(init.body) }); return { ok: true, json: async () => ({}) } }
    assert.equal(await call({ events: [stranger] }), 200)
    assert.equal(sent.length, 1)
    assert.match(sent[0].url, /reply/)
    assert.deepEqual(sent[0].body.messages, [{ type: 'text', text: STRANGER_REPLY }])
    assert.equal(sent[0].body.replyToken, 'r')
    const grp = { ...stranger, source: { type: 'group', groupId: 'G', userId: 'Ucoworker' } }
    assert.equal(await call({ events: [grp, { type: 'follow', replyToken: 'r', source: { type: 'user', userId: 'Ucoworker' } }] }), 200)
    assert.equal(sent.length, 1) // groups and follows stay silent
    globalThis.fetch = async () => { fetched++; return { ok: true, json: async () => ({}) } }
    assert.equal(await call({ events: [] }, 'bad'), 401)
    delete process.env.LINE_CHANNEL_SECRET
    assert.equal(await call({ events: [] }), 401)
  } finally {
    globalThis.fetch = realFetch
    for (const k of ['LINE_CHANNEL_SECRET', 'LINE_USER_ID', 'LINE_CHANNEL_TOKEN']) { if (k in env) process.env[k] = env[k]; else delete process.env[k] }
  }
})
