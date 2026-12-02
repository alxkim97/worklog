// Orbit chat: Alex messages the Orbit LINE account ("today", "next week",
// "banocinoral") and gets a card back. Pure functions — what a message asks
// for (parse), which rows that needs (need), and the card (answer). The
// webhook (api/orbit.js) does the signature check, the loading and the reply.
//
// Keywords, not free text: forgiving matching in English plus a few Thai
// words, and quick-reply buttons under every answer. Only WorkLog for now;
// other apps can add their own kinds here later.
import { addDays, addMonths, fromStr, weekday, weekdayLong, shortDate, monthYear } from '../src/dates.js'
import { holidayOn, isHolidayRow } from './holidays.js'
import { rdDay, isOwn, isOpen, isPvStep, isRdLine, isSheet, lotName, pvLots, clashesOn } from './rd.js'
import {
  dayItems, rangeItems, lotRows, activityRow, product, counts, plural, dayLabel as dd, briefOf, colorOf, stepName,
} from './messages.js'
import { act, iconUrl } from './lineCards.js'

const WD = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
  'อาทิตย์': 0, 'จันทร์': 1, 'อังคาร': 2, 'พุธ': 3, 'พฤหัส': 4, 'พฤหัสบดี': 4, 'ศุกร์': 5, 'เสาร์': 6,
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const monthOf = w => MONTHS.indexOf(String(w).slice(0, 3))
const MONTH_FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
// 'dec' / 'december' alone (not 'decor'); 'sept' too
const monthWord = w => { const m = monthOf(w); return m >= 0 && (MONTH_FULL[m].startsWith(w) || w === 'sept') ? m : -1 }
const ym = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`
const validMonth = s => /^\d{4}-\d{2}$/.test(s) && +s.slice(5) >= 1 && +s.slice(5) <= 12 && +s.slice(0, 4) >= 2020 && +s.slice(0, 4) <= 2040
// Words that carry no meaning in a request ("what's on for friday?").
const FILLER = new Set(['what', "what's", 'whats', 'is', 'are', 'on', 'for', 'show', 'me', 'the', 'please', 'pls', 'plan',
  'activity', 'activities', 'schedule', 'hey', 'hi', 'orbit', 'any', 'do', 'i', 'have', 'there', 'about', 'of', 'in', 'at', 'a'])

const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const validDay = (y, m, d) => m >= 0 && m < 12 && d >= 1 && d <= new Date(y, m + 1, 0).getDate()
// '4 dec' with no year: this year, or next year if that is long past.
function pickYear(m, d, today) {
  const y = +today.slice(0, 4)
  if (!validDay(y, m, d)) return null
  const s = iso(y, m, d)
  return s < addDays(today, -60) ? (validDay(y + 1, m, d) ? iso(y + 1, m, d) : null) : s
}

// Saturday ends the week (Alex's weeks run Sun → Sat).
const saturdayOf = d => addDays(d, 6 - fromStr(d).getDay())

// Text → what it asks for:
//   { kind: 'help' } | { kind: 'day', date } | { kind: 'week', from, to, which }
//   { kind: 'lots' } | { kind: 'tasks' } | { kind: 'clashes' } | { kind: 'lot', q }
//   { kind: 'cal', month: 'YYYY-MM' }  the month calendar ("pick a date", "dec",
//   the calendar's ◀ / ▶ = 'month 2026-12')
export function parse(input, today) {
  const s = String(input || '').toLowerCase().replace(/[’`]/g, "'").replace(/[?!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim()
  const words = s.split(' ').filter(w => w && !FILLER.has(w))
  const rest = words.join(' ')
  if (!rest || /^(help|menu|\?|commands?|start|hello|ช่วย|ช่วยด้วย|เมนู|สวัสดี)$/.test(rest)) return { kind: 'help' }

  if (/\b(today|now|tdy)\b|วันนี้/.test(s)) return { kind: 'day', date: today }
  if (/\b(tomorrow|tomorow|tmr|tmrw)\b|พรุ่งนี้/.test(s)) return { kind: 'day', date: addDays(today, 1) }
  if (/\byesterday\b|เมื่อวาน/.test(s)) return { kind: 'day', date: addDays(today, -1) }
  // 'week 2026-12-13' (the card's ◀ / ▶): the Sun → Sat week holding that day
  const wm = rest.match(/^week (\d{4}-\d{2}-\d{2})$/)
  if (wm && validDay(+wm[1].slice(0, 4), wm[1].slice(5, 7) - 1, +wm[1].slice(8))) {
    const from = addDays(wm[1], -fromStr(wm[1]).getDay()), to = addDays(from, 6)
    if (from <= today && today <= to) return { kind: 'week', which: 'this', from: today, to }
    if (addDays(from, -7) <= today && today < from) return { kind: 'week', which: 'next', from, to }
    return { kind: 'week', which: 'at', from, to }
  }
  if (/^(more|อื่นๆ|เพิ่มเติม)$/.test(rest)) return { kind: 'more' }
  const cm = rest.match(/^(?:month|cal|calendar) (\d{4}-\d{2})$/)
  if (cm && validMonth(cm[1])) return { kind: 'cal', month: cm[1] }
  if (/^(pick( date)?|date|dates|calendar|cal|month|this month|ปฏิทิน|เลือกวัน(ที่)?)$/.test(rest)) return { kind: 'cal', month: today.slice(0, 7) }
  if (/^(next month|เดือนหน้า)$/.test(rest)) return { kind: 'cal', month: addMonths(today, 1).slice(0, 7) }
  if (/^(last month|เดือนที่แล้ว)$/.test(rest)) return { kind: 'cal', month: addMonths(today, -1).slice(0, 7) }
  // a month name alone ('dec', 'january 2027'): this year's, or next year's if it is long past
  const mw = rest.match(/^([a-z]{3,9})(?: (\d{4}))?$/)
  if (mw && monthWord(mw[1]) >= 0) {
    const m = monthWord(mw[1]), y = +today.slice(0, 4)
    const month = mw[2] ? ym(+mw[2], m) : ym(m < +today.slice(5, 7) - 3 ? y + 1 : y, m)
    if (validMonth(month)) return { kind: 'cal', month }
  }
  if (/\bnext (week|wk)\b|สัปดาห์หน้า|อาทิตย์หน้า/.test(s)) {
    const from = addDays(saturdayOf(today), 1)
    return { kind: 'week', which: 'next', from, to: addDays(from, 6) }
  }
  if (/\b(this )?(week|wk)\b|สัปดาห์นี้|อาทิตย์นี้|สัปดาห์/.test(s)) return { kind: 'week', which: 'this', from: today, to: saturdayOf(today) }
  if (/^(pv|pvs|pv lots?|lots|active lots|ล็อต|ล๊อต)$/.test(rest)) return { kind: 'lots' }
  if (/^(my )?(tasks?|todo|to do|to-do|overdue|งาน)$/.test(rest)) return { kind: 'tasks' }
  if (/^clash(es)?$/.test(rest)) return { kind: 'clashes' }
  // "products" = the menu; "products pv" / "products regular" filter it, anything
  // else after it ("products cream") filters by name.
  const pm = rest.match(/^(?:products?|สินค้า)(?:\s+(.+))?$/)
  if (pm) {
    const arg = (pm[1] || '').trim()
    const filter = /^pvs?$/.test(arg) ? 'pv' : /^(regular|other|others|normal)$/.test(arg) ? 'regular' : 'all'
    return { kind: 'products', filter, q: filter === 'all' ? arg : '' }
  }

  // A weekday: the coming one (today counts); "next fri" = the one in next week.
  const wd = words.map(w => w.replace(/^วัน/, '')).find(w => w in WD)
  if (wd != null && words.length <= 2) {
    const want = WD[wd]
    let d = addDays(today, (want - fromStr(today).getDay() + 7) % 7)
    if (/\bnext\b/.test(s) && d <= saturdayOf(today)) d = addDays(d, 7)
    return { kind: 'day', date: d }
  }

  // A date: '4 dec', 'dec 4', '4/12', '4/12/2026', '2026-12-04'; a weekday
  // in front is fine ('tue 8 dec').
  const dr = wd != null ? words.filter(w => !(w.replace(/^วัน/, '') in WD)).join(' ') : rest
  let m
  if ((m = dr.match(/^(\d{4})-(\d{2})-(\d{2})$/)) && validDay(+m[1], m[2] - 1, +m[3])) return { kind: 'day', date: dr }
  if ((m = dr.match(/^(\d{1,2})\s*([a-z]{3,9})$/)) && monthOf(m[2]) >= 0) {
    const d = pickYear(monthOf(m[2]), +m[1], today); if (d) return { kind: 'day', date: d }
  }
  if ((m = dr.match(/^([a-z]{3,9})\s*(\d{1,2})$/)) && monthOf(m[1]) >= 0) {
    const d = pickYear(monthOf(m[1]), +m[2], today); if (d) return { kind: 'day', date: d }
  }
  if ((m = dr.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/))) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null
    const d = y ? (validDay(y, m[2] - 1, +m[1]) ? iso(y, m[2] - 1, +m[1]) : null) : pickYear(m[2] - 1, +m[1], today)
    if (d) return { kind: 'day', date: d }
  }

  // Anything else is a product / lot to look up ("what's next for banocinoral").
  const q = words.filter(w => !['next', 'when', "when's", 'whens', 'lot', 'lots'].includes(w)).join(' ').trim()
  const lotNo = s.match(/\blot\s*#?\s*([0-9a-z-]+)/)
  if (!q && !lotNo) return { kind: 'help' }
  return { kind: 'lot', q: q || lotNo[1] }
}

// What a product search matches on. 'lebrex pv2 03' → name words, pv, lot.
export function lotQuery(q) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean)
  const pv = words.find(w => /^pv\d$/.test(w)) || null
  // A number is the lot when it stands alone ("04") or has a leading zero
  // ("banocinoral 04"). A 1-2 digit number beside a name could be either the lot
  // or part of the name ("banocinoral 4" / "Procoxib 90"): `maybe`, see matchesLot.
  // 3 digits without a zero are a strength ("Lebrex 200"): part of the name.
  const nums = words.filter(w => /^\d{1,3}$/.test(w))
  const lot = nums.find(w => words.length === 1 || /^0/.test(w)) || null
  const maybe = lot ? null : nums.find(w => /^\d{1,2}$/.test(w)) || null
  // Pack sizes ("10x10's", "50x1g", "500's") are dropped: the sheet writes them
  // with apostrophes the search can't match, and a name is enough to find a product.
  const name = words.filter(w => w !== pv && w !== lot && w !== maybe && /[a-z฀-๿0-9]/.test(w)).map(w => w.replace(/[^a-z0-9฀-๿+-]/g, '')).filter(w => w && !/^\d+(x\d+[a-z]*|s)$/.test(w))
  return { name, pv, lot, ...(maybe && { maybe }) }
}

// Which rows the webhook should load:
//   { range: [from, to] }  plan rows on those days + open own tasks
//   { lots: [from, to] }   PV rows in that window
//   { own: true }          open own tasks
//   { search }             sheet rows whose product matches (see lotQuery)
export function need(intent, today) {
  switch (intent.kind) {
    case 'day': return { range: [intent.date, intent.date] }
    case 'week': return { range: [intent.from, intent.to] }
    case 'cal': return { range: [`${intent.month}-01`, addDays(addMonths(`${intent.month}-01`, 1), -1)] }
    case 'clashes': return { range: [today, addDays(today, 20)] }
    case 'lots': return { lots: [addDays(today, -60), addDays(today, 120)] }
    case 'products': return { products: [addDays(today, -90), addDays(today, 270)] }
    case 'tasks': return { own: true }
    case 'lot': return { search: lotQuery(intent.q) }
    default: return {}
  }
}

const sameLot = (t, lot) => String(t.lot_number || '').replace(/^0+/, '') === lot.replace(/^0+/, '')
export function matchesLot(t, { name, pv, lot, maybe }) {
  const n = lotName(t).toLowerCase()
  if (!name.every(w => n.includes(w))) return false
  if (pv && !new RegExp(`\\b${pv}\\b`).test(n)) return false
  if (lot && !sameLot(t, lot)) return false
  // "procoxib 90": the number is the lot, or a word of the product's name
  if (maybe && !sameLot(t, maybe) && !n.split(/[^a-z0-9]+/).includes(maybe)) return false
  return true
}

const cap = s => s[0].toUpperCase() + s.slice(1)
const REL = { 0: 'Today', 1: 'Tomorrow', '-1': 'Yesterday' }
const dayGap = (d, today) => Math.round((fromStr(d) - fromStr(today)) / 86400000)
function relTitle(d, today) {
  const rel = REL[dayGap(d, today)]
  return rel ? `${rel} · ${dd(d)}` : `${weekdayLong(d)} ${shortDate(d)}`
}

// ── Answers (message models for lib/lineCards.js) ──
export function dayCard(tasks, d, today) {
  const x = rdDay(tasks, d)
  const { sections, items } = dayItems(x)
  const overdue = d === today
    ? tasks.filter(t => isOwn(t) && isOpen(t) && t.due_date && t.due_date < today && !t.sheet_removed_at).sort((a, b) => a.due_date.localeCompare(b.due_date))
    : []
  if (overdue.length) sections.push({ label: 'Overdue', rows: overdue.map(t => ({ bold: t.title, sub: `was due ${dd(t.due_date)}`, tone: 'bad' })) })
  const c = counts(x)
  const rel = REL[dayGap(d, today)]
  const head = rel || `${weekdayLong(d)} ${shortDate(d)}`
  const empty = !sections.length
  const hol = holidayOn(tasks, d)
  const prev = addDays(d, -1), next = addDays(d, 1)
  const step = (to, label) => ({ label, data: `day=${to}`, displayText: dd(to) })
  // the strip: each lot on this day, tap = what's next for it
  const lots = new Map()
  for (const t of [...x.pv, ...x.rdLine]) {
    const r = activityRow(t)
    lots.set(briefOf(r), { label: briefOf(r), text: `${briefOf(r)}${r.lot ? ` ${r.lot}` : ''}`, icon: r.pv ? 'pv' : 'products' })
  }
  return {
    eyebrow: rel || weekdayLong(d),
    title: dd(d),
    subtitle: [hol && `Holiday · ${hol.name}`, ...c].filter(Boolean).join(' · ') || 'A clear day for R&D',
    sections,
    note: empty && !hol ? 'Nothing on the R&D plan.' : null,
    nav: [step(prev, `◀ ${weekday(prev)} ${+prev.slice(8)}`), step(next, `${weekday(next)} ${+next.slice(8)} ▶`)],
    quick: [...lots.values()].slice(0, 6),
    alt: `${head}: ${hol ? `holiday (${hol.name}) · ` : ''}${items.length ? items.join(' · ') : 'nothing on the R&D plan'}${overdue.length ? ` · ${overdue.length} overdue` : ''}`,
  }
}

// '6 – 12 Dec', '27 Dec – 2 Jan'
const span = (from, to) => (from === to ? shortDate(from)
  : from.slice(0, 7) === to.slice(0, 7) ? `${+from.slice(8)} – ${shortDate(to)}` : `${shortDate(from)} – ${shortDate(to)}`)

export function weekCard(tasks, { from, to, which }, today) {
  const w = rangeItems(tasks, from, to)
  const pvLotsN = w.lots.filter(l => l.pv).length, rdN = w.lots.length - pvLotsN
  const what = [pvLotsN && plural(pvLotsN, 'PV lot'), rdN && plural(rdN, 'R&D-line product'), w.own.length && plural(w.own.length, 'task')].filter(Boolean)
  const title = which === 'next' ? 'Next week' : which === 'at' ? `Week of ${dd(from)}` : from === today ? 'Rest of this week' : 'This week'
  const items = [...w.lots.map(l => `${briefOf(l)} ${l.flow}`), ...w.own.map(t => t.title)]
  const sun = addDays(to, -6)
  const wk = (d, label) => ({ label, data: `week=${d}`, displayText: `Week of ${shortDate(d)}` })
  // the strip: the busy days, tap = that day
  const busy = []
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const y = rdDay(tasks, d)
    if (y.pv.length || y.rdLine.length || y.tasks.length || y.meetings.length) busy.push({ label: `${weekday(d)} ${+d.slice(8)}`, data: `day=${d}`, displayText: dd(d), icon: 'day' })
  }
  return {
    eyebrow: which === 'at' ? 'Week' : title,
    title: span(from, to),
    subtitle: what.join(' · ') || 'Nothing on the R&D plan',
    sections: w.rows.length ? [{ rows: w.rows }] : [],
    note: w.rows.length ? null : 'Nothing on the R&D plan these days.',
    nav: [wk(addDays(sun, -7), '◀ Week before'), wk(addDays(sun, 7), 'Week after ▶')],
    quick: busy.slice(0, 7),
    alt: `${title}: ${items.length ? items.join(' · ') : 'nothing on the R&D plan'}${w.clashDays.length ? ` · ⚠ clash ${w.clashDays.map(y => weekday(y.d)).join(', ')}` : ''}`,
  }
}

// One swipe card per PV lot: how far it is (a bar, one block per step),
// its next steps, and a button for the whole lot.
function lotSlide(l, today) {
  const p = product(l.name)
  const lastOf = new Map()
  for (const s of l.steps) lastOf.set(stepName(s) || 'Step', s.due_date)
  const total = lastOf.size, done = [...lastOf.values()].filter(d => d < today).length
  const up = l.steps.filter(s => s.due_date >= today)
  const color = colorOf(up[0]?.section) || colorOf(l.steps[0]?.section)
  const lines = up.length ? lotRows(up)[0].lines.slice(0, 4) : []
  const q = [briefOf({ name: p.name, pv: p.pv }), l.lot].filter(Boolean).join(' ')
  return {
    eyebrow: [p.pv, l.lot && `Lot ${l.lot}`].filter(Boolean).join(' · ') || 'Lot',
    title: p.name,
    subtitle: `${done} of ${plural(total, 'step')} done · ends ${dd(l.last)}`,
    sections: [{ rows: [{ bar: { done, total: Math.min(total, 10), color } }, ...(lines.length ? [{ steps: lines, color }] : [])] }],
    nav: [{ label: 'All steps', text: q, icon: 'steps' }],
    alt: '',
  }
}

const LOTS_SHOWN = 12
export function lotsCard(tasks, today) {
  const lots = pvLots(tasks, today).filter(l => l.last >= today)
  const rows = lots.slice(0, LOTS_SHOWN).map(l => {
    const next = l.steps.find(s => s.due_date >= today)
    const p = product(l.name)
    const small = [`Next ${stepName(next) || 'step'} · ${dd(next.due_date)}`, l.last !== next.due_date && `ends ${dd(l.last)}`].filter(Boolean).join(' · ')
    return { name: p.name, pv: p.pv, lot: l.lot || null, color: colorOf(next.section), small }
  })
  return {
    cards: lots.slice(0, LOTS_SHOWN).map(l => lotSlide(l, today)),
    quick: [{ label: 'Products', text: 'products', icon: 'products' }, { label: 'Tasks', text: 'tasks', icon: 'tasks' }],
    title: 'PV lots',
    subtitle: lots.length ? `${plural(lots.length, 'lot')} running or coming up` : 'No PV lots coming up',
    sections: rows.length ? [{ rows }] : [],
    note: lots.length > LOTS_SHOWN ? `+${lots.length - LOTS_SHOWN} more in WorkLog` : rows.length ? null : 'Nothing on the plan for the next four months.',
    alt: `PV lots: ${rows.map(r => `${briefOf(r)}${r.lot ? ` Lot ${r.lot}` : ''} (${r.small.split(' · ').slice(0, 2).join(' ')})`).join(' · ') || 'none coming up'}`,
  }
}

// The product menu: one button per product, PV products apart from regular
// ones. Tap = the same as typing its name. "products pv|regular" filters by
// kind, "products cream" by name.
// The sheet's cell text → the product names in it. Pack sizes, lot numbers
// in brackets, "#2", "lot 12", Thai notes and joined products ("A 10g(02),
// B 12x5g") all come off, so each product is one button:
//   "Hashi kare salt 30x1.7g (08)#2" → "Hashi kare salt"
//   "Contac Pain 30g(02), MASAGA cream 12x30 g" → "Contac Pain", "MASAGA cream"
// Cleaning / calibration / engineering rows are not products.
export const baseNames = full => String(full).split(',').map(s => s
  .replace(/[฀-๿].*$/, ' ')
  .replace(/\([^)]*\)?/g, ' ')
  .replace(/#\d+/g, ' ')
  .replace(/\bpv\d?\b/gi, ' ')
  .replace(/\blot\s*\d+/gi, ' ')
  .replace(/\b\d+(\.\d+)?\s*[x×]\s*\d+(\.\d+)?\s*\S*/gi, ' ')
  .replace(/\b\d+(\.\d+)?\s*(g|mg|ml|l|kg)\b/gi, ' ')
  .replace(/\b\d+'s\b/gi, ' ')
  .replace(/[*]+/g, ' ').replace(/\s+/g, ' ').trim())
  .filter(n => n.length >= 3 && /^[A-Za-z][A-Za-z0-9]/.test(n) && !/^(cal|clean|cleanroom|en|ce|steam|supplier|th|hydrolic|hydraulic)\b/i.test(n))

export function productsCard(tasks, { filter = 'all', q = '' } = {}, today) {
  const lower = new Set()
  const fresh = n => !lower.has(n.toLowerCase()) && lower.add(n.toLowerCase())
  const pvNames = []
  for (const l of pvLots(tasks, today).filter(l => l.last >= today)) for (const n of baseNames(l.name)) if (fresh(n)) pvNames.push(n)
  const regular = []
  for (const t of tasks) {
    if (!isSheet(t) || t.sheet_removed_at || isHolidayRow(t)) continue
    for (const n of baseNames(lotName(t))) if (fresh(n)) regular.push(n)
  }
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean)
  const match = n => words.every(w => n.toLowerCase().includes(w))
  const pvShown = filter === 'regular' ? [] : pvNames.filter(match)
  const regShown = filter === 'pv' ? [] : regular.filter(match).sort((a, b) => a.localeCompare(b))
  const btn = dark => n => ({ button: { label: n.length > 20 ? `${n.slice(0, 19)}…` : n, text: n, dark }, text: n })
  const sections = []
  if (pvShown.length) sections.push({ label: 'PV · running or coming up', rows: pvShown.map(btn(true)) })
  if (regShown.length) sections.push({ label: 'Regular', rows: regShown.map(btn(false)) })
  const total = pvShown.length + regShown.length
  const what = filter === 'pv' ? 'PV only' : filter === 'regular' ? 'Regular only' : null
  const filters = [{ label: 'PV only', text: 'products pv', f: 'pv', icon: 'pv' }, { label: 'Regular', text: 'products regular', f: 'regular', icon: 'products' }, { label: 'All', text: 'products', f: 'all', icon: 'products' }]
  return {
    eyebrow: 'Products',
    title: total ? plural(total, 'product') : 'Nothing matches',
    subtitle: [pvShown.length && `${pvShown.length} PV`, regShown.length && `${regShown.length} regular`, what, q && `"${q}"`, total && 'tap one for what’s next'].filter(Boolean).join(' · '),
    sections,
    nav: filters.filter(x => x.f !== filter || q).map(({ label, text, icon }) => ({ label, text, icon })).slice(0, 2),
    note: total ? 'Type "products cream" to filter by name.' : `No product matches${q ? ` "${q}"` : ''}.`,
    alt: `Products: ${[...pvShown, ...regShown].slice(0, 12).join(' · ') || 'none'}${total > 12 ? ` · +${total - 12} more` : ''}`,
  }
}

export function tasksCard(tasks, today) {
  const open = tasks.filter(t => isOwn(t) && isOpen(t) && !t.sheet_removed_at)
  const late = open.filter(t => t.due_date && t.due_date < today).sort((a, b) => a.due_date.localeCompare(b.due_date))
  const soon = open.filter(t => t.due_date && t.due_date >= today).sort((a, b) => a.due_date.localeCompare(b.due_date))
  const undated = open.filter(t => !t.due_date)
  const sections = []
  if (late.length) sections.push({ label: 'Overdue', rows: late.map(t => ({ bold: t.title, sub: `was due ${dd(t.due_date)}`, tone: 'bad' })) })
  if (soon.length) sections.push({ label: 'Coming up', rows: soon.map(t => ({ bold: t.title, sub: relTitle(t.due_date, today) })) })
  if (undated.length) sections.push({ label: 'No date', rows: undated.map(t => ({ bold: t.title })) })
  return {
    title: 'Your tasks',
    subtitle: open.length ? [plural(open.length, 'open task'), late.length && `${late.length} overdue`].filter(Boolean).join(' · ') : 'Nothing open',
    sections,
    note: open.length ? null : 'All done.',
    alt: `Tasks: ${[...late.map(t => `${t.title} (overdue)`), ...soon.map(t => `${t.title} ${dd(t.due_date)}`), ...undated.map(t => t.title)].join(' · ') || 'nothing open'}`,
  }
}

export function clashesCard(tasks, today, days = 21) {
  const rows = []
  for (let i = 0; i < days; i++) {
    const d = addDays(today, i)
    for (const c of clashesOn(tasks, d)) {
      rows.push({
        bold: `⚠ ${dd(d)}`, tone: 'warn',
        sub: c.tasks.map(t => { const r = activityRow(t); return `${briefOf(r)}${r.step ? ` ${r.step}` : ''}${isRdLine(t) && !isPvStep(t) ? ' (R&D line)' : ''}` }).join('\n'),
      })
    }
  }
  return {
    title: 'Clashes',
    subtitle: `Next ${days / 7} weeks · ${rows.length ? plural(rows.length, 'clash', 'clashes') : 'none'}`,
    sections: rows.length ? [{ rows }] : [],
    note: rows.length ? null : 'No two lots share a room on the same day.',
    alt: rows.length ? `Clashes: ${rows.map(r => r.bold.slice(2)).join(', ')}` : 'No clashes in the next 3 weeks',
  }
}

// "What's next" for a product or lot: one activity per lot with its
// upcoming steps; lots that are finished say when.
const LOTS_PER_ANSWER = 4
export function lotCard(tasks, q, today) {
  const query = lotQuery(q)
  const found = tasks.filter(t => isSheet(t) && !t.sheet_removed_at && t.due_date && matchesLot(t, query))
  const groups = new Map()
  for (const t of found) {
    const k = `${lotName(t)}|${t.lot_number || ''}`
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(t)
  }
  const lots = [...groups.values()].map(rows => {
    rows.sort((a, b) => a.due_date.localeCompare(b.due_date))
    const up = rows.filter(t => t.due_date >= today), past = rows.filter(t => t.due_date < today)
    return { rows, up, past, pv: rows.some(isPvStep), rd: rows.some(t => isPvStep(t) || isRdLine(t)), next: up[0]?.due_date, last: rows[rows.length - 1].due_date }
  }).sort((a, b) => (!!b.next - !!a.next) || (b.rd - a.rd) || (a.next ? a.next.localeCompare(b.next) : b.last.localeCompare(a.last)))

  if (!lots.length) {
    return { ...helpCard(), title: 'Nothing found', subtitle: `No product or lot matches "${q}"`, alt: `Nothing found for "${q}"` }
  }
  const shown = lots.slice(0, LOTS_PER_ANSWER)
  const rows = shown.map(l => {
    if (l.up.length) {
      const r = lotRows(l.up)[0]
      const last = l.past[l.past.length - 1]
      return { ...r, small: last ? `Done: ${stepName(last) || 'step'} ${dd(last.due_date)}` : undefined }
    }
    const last = l.past[l.past.length - 1]
    return activityRow(last, { small: `Finished · last ${stepName(last) || 'step'} ${dd(last.due_date)}` })
  })
  const one = shown.length === 1 ? shown[0] : null
  const head = one ? product(lotName(one.rows[0])) : null
  const nextOf = l => (l.up.length ? `next ${stepName(l.up[0]) || 'step'} ${dd(l.up[0].due_date)}` : `finished ${dd(l.last)}`)
  return {
    title: one ? head.name : `"${q}"`,
    subtitle: one ? cap(nextOf(one)) : `${plural(lots.length, 'lot')}${lots.length > shown.length ? `, showing the ${shown.length} that matter most` : ''}`,
    sections: [{ rows }],
    note: lots.length > shown.length ? `+${lots.length - shown.length} more — add the lot number or PV (e.g. "${query.name[0] || q} pv2")` : null,
    alt: rows.map((r, i) => `${briefOf(r)}${r.lot ? ` Lot ${r.lot}` : ''}: ${nextOf(shown[i])}`).join(' · '),
  }
}

export function helpCard() {
  return {
    eyebrow: 'Orbit',
    title: 'Ask Orbit',
    subtitle: 'The menu below, or type one of these',
    sections: [{
      rows: [
        { bold: 'today · tomorrow · fri · 4 dec', sub: "One day: PV steps, R&D line, your tasks" },
        { bold: 'this week · next week', sub: 'The days grouped by lot' },
        { bold: 'banocinoral · lebrex pv2 · lot 04', sub: "What's next for a product or lot" },
        { bold: 'pv lots', sub: 'PV lots running or coming up' },
        { bold: 'products · products cream', sub: 'Every product as tiles, PV apart from regular; add a word to filter' },
        { bold: 'tasks · clashes · more', sub: 'Your open tasks · two lots in one room · the rest' },
      ],
    }],
    note: 'Thai works too: วันนี้ · พรุ่งนี้ · สัปดาห์นี้ · สัปดาห์หน้า',
    alt: 'Ask Orbit: today, tomorrow, this week, next week, a product or lot, pv lots, tasks',
  }
}

// "More" (the menu's last tile): what the menu tiles don't hold.
export function moreCard(today) {
  const b = (label, text, icon) => ({ button: { label, text, icon }, text: label })
  return {
    eyebrow: 'Orbit',
    title: 'More',
    subtitle: 'Or type a product, a lot or a date',
    sections: [{
      rows: [
        b('Tomorrow', 'tomorrow', 'tomorrow'), b('Products', 'products', 'products'), b('Your tasks', 'tasks', 'tasks'),
        b('Clashes', 'clashes', 'clashes'), b('Yesterday', 'yesterday', 'yesterday'), b('Help', 'help', 'help'),
      ],
    }],
    note: 'Try: banocinoral · lot 04 · fri · 4 dec · สัปดาห์หน้า',
    alt: 'Orbit: calendar, products, tasks, clashes, help',
  }
}

// "Pick a date": a postback that answers with the month calendar
// (api/orbit.js eventText: 'month=YYYY-MM' → 'month YYYY-MM', 'cal' → this month).
export const calButton = (day, label = 'Pick a date') => ({
  label, icon: 'calendar', displayText: label,
  data: day && /^\d{4}-\d{2}/.test(day) ? `month=${day.slice(0, 7)}` : 'cal',
})

// The month calendar: tap a day = that day's card; ◀ / ▶ = the month before / after.
// Today a purple disc, company / sheet holidays grey, days with R&D work dotted.
export function calCard(tasks, month, today) {
  const first = `${month}-01`
  const days = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate()
  const lead = fromStr(first).getDay()
  const cells = Array(lead).fill(null)
  const busy = [], hols = []
  for (let n = 1; n <= days; n++) {
    const d = `${month}-${String(n).padStart(2, '0')}`
    const x = rdDay(tasks, d)
    const dot = !!(x.pv.length || x.rdLine.length || x.tasks.length || x.meetings.length)
    const hol = holidayOn(tasks, d)
    const g = fromStr(d).getDay()
    if (dot) busy.push(d)
    if (hol) hols.push({ d, name: hol.name })
    cells.push({ d, n, label: dd(d), ...(d === today && { today: true }), ...(dot && { dot: true }), ...(hol && { hol: true }), ...((g === 0 || g === 6) && { weekend: true }), ...(d < today && { past: true }) })
  }
  while (cells.length % 7) cells.push(null)
  const weeks = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  const prev = addMonths(first, -1), next = addMonths(first, 1)
  const mon = s => MONTH_FULL[+s.slice(5, 7) - 1].slice(0, 3).replace(/^./, c => c.toUpperCase())
  const go = (s, label) => ({ label, data: `month=${s.slice(0, 7)}`, displayText: monthYear(s) })
  const thisMonth = month === today.slice(0, 7)
  return {
    eyebrow: 'Pick a date',
    title: monthYear(first),
    subtitle: [busy.length ? `R&D work on ${plural(busy.length, 'day')}` : 'No R&D work', hols.length && plural(hols.length, 'holiday'), 'tap a day'].filter(Boolean).join(' · '),
    sections: [{ rows: [{ month: { weeks } }] }],
    note: hols.length ? `Holidays: ${hols.map(h => `${+h.d.slice(8)} ${h.name}`).join(' · ')}` : null,
    nav: [go(prev, `◀ ${mon(prev)}`), go(next, `${mon(next)} ▶`)],
    noPick: true,
    quick: [
      ...(thisMonth ? [] : [{ label: 'This month', data: `month=${today.slice(0, 7)}`, displayText: monthYear(today), icon: 'calendar' }]),
      { label: 'Today', text: 'today', icon: 'today' },
      { label: 'Tomorrow', text: 'tomorrow', icon: 'tomorrow' },
      { label: 'Next week', text: 'next week', icon: 'nextweek' },
    ],
    alt: `${monthYear(first)}: ${busy.length ? `R&D work on ${busy.map(d => +d.slice(8)).join(', ')}` : 'no R&D work'}${hols.length ? ` · holidays ${hols.map(h => +h.d.slice(8)).join(', ')}` : ''}`,
  }
}

// What the strip offers after each kind of answer, when the card has none of its own.
const QUICK = {
  lot: [{ label: 'PV lots', text: 'pv lots', icon: 'pv' }, { label: 'Products', text: 'products', icon: 'products' }],
  tasks: [{ label: 'Clashes', text: 'clashes', icon: 'clashes' }],
  clashes: [{ label: 'Tasks', text: 'tasks', icon: 'tasks' }],
}

export function answer(intent, tasks, today) {
  const m = (() => {
    switch (intent.kind) {
      case 'day': return dayCard(tasks, intent.date, today)
      case 'week': return weekCard(tasks, intent, today)
      case 'lots': return lotsCard(tasks, today)
      case 'products': return productsCard(tasks, intent, today)
      case 'tasks': return tasksCard(tasks, today)
      case 'clashes': return clashesCard(tasks, today)
      case 'lot': return lotCard(tasks, intent.q, today)
      case 'more': return moreCard(today)
      case 'cal': return calCard(tasks, intent.month, today)
      default: return helpCard()
    }
  })()
  return m.quick ? m : { ...m, quick: QUICK[intent.kind] || [] }
}

// The strip above the keyboard (LINE quick reply). The menu panel (rich menu,
// scripts/line-richmenu.js) holds Today / Tomorrow / weeks / PV lots / More,
// so the strip only has "Pick a date" (Orbit's month calendar, calCard, on
// the month of the day asked about) and what follows from this answer (m.quick): the
// lots on a day, the busy days of a week, … ◀ / ▶ live in the card itself.
// Each item shows its icon (q-<icon>.png, the lilac tile) when it names one.
export function quickReply(intent = {}, today, m = null) {
  const items = [...(m?.noPick ? [] : [calButton(intent.date || intent.from || today)]), ...(m?.quick || [])]
  return {
    items: items.slice(0, 13).map(n => {
      const imageUrl = n.icon && iconUrl(n.icon, 'q')
      return { type: 'action', ...(imageUrl && { imageUrl }), action: act(n) }
    }),
  }
}
