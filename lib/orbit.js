// Orbit chat: Alex messages the Orbit LINE account ("today", "next week",
// "banocinoral") and gets a card back. Pure functions — what a message asks
// for (parse), which rows that needs (need), and the card (answer). The
// webhook (api/orbit.js) does the signature check, the loading and the reply.
//
// Keywords, not free text: forgiving matching in English plus a few Thai
// words, and quick-reply buttons under every answer. Only WorkLog for now;
// other apps can add their own kinds here later.
import { addDays, fromStr, weekday, weekdayLong, shortDate } from '../src/dates.js'
import { holidayOn, isHolidayRow } from './holidays.js'
import { rdDay, isOwn, isOpen, isPvStep, isRdLine, isSheet, lotName, pvLots, clashesOn } from './rd.js'
import {
  dayItems, rangeItems, lotRows, activityRow, product, counts, plural, dayLabel as dd, briefOf, colorOf, stepName,
} from './messages.js'

const WD = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
  'อาทิตย์': 0, 'จันทร์': 1, 'อังคาร': 2, 'พุธ': 3, 'พฤหัส': 4, 'พฤหัสบดี': 4, 'ศุกร์': 5, 'เสาร์': 6,
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const monthOf = w => MONTHS.indexOf(String(w).slice(0, 3))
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
export function parse(input, today) {
  const s = String(input || '').toLowerCase().replace(/[’`]/g, "'").replace(/[?!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim()
  const words = s.split(' ').filter(w => w && !FILLER.has(w))
  const rest = words.join(' ')
  if (!rest || /^(help|menu|\?|commands?|start|hello|ช่วย|ช่วยด้วย|เมนู|สวัสดี)$/.test(rest)) return { kind: 'help' }

  if (/\b(today|now|tdy)\b|วันนี้/.test(s)) return { kind: 'day', date: today }
  if (/\b(tomorrow|tomorow|tmr|tmrw)\b|พรุ่งนี้/.test(s)) return { kind: 'day', date: addDays(today, 1) }
  if (/\byesterday\b|เมื่อวาน/.test(s)) return { kind: 'day', date: addDays(today, -1) }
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

  // A date: '4 dec', 'dec 4', '4/12', '4/12/2026', '2026-12-04'.
  let m
  if ((m = rest.match(/^(\d{4})-(\d{2})-(\d{2})$/)) && validDay(+m[1], m[2] - 1, +m[3])) return { kind: 'day', date: rest }
  if ((m = rest.match(/^(\d{1,2})\s*([a-z]{3,9})$/)) && monthOf(m[2]) >= 0) {
    const d = pickYear(monthOf(m[2]), +m[1], today); if (d) return { kind: 'day', date: d }
  }
  if ((m = rest.match(/^([a-z]{3,9})\s*(\d{1,2})$/)) && monthOf(m[1]) >= 0) {
    const d = pickYear(monthOf(m[1]), +m[2], today); if (d) return { kind: 'day', date: d }
  }
  if ((m = rest.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/))) {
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
function relTitle(d, today) {
  const k = Math.round((fromStr(d) - fromStr(today)) / 86400000)
  const rel = { 0: 'Today', 1: 'Tomorrow', '-1': 'Yesterday' }[k]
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
  const title = relTitle(d, today)
  const empty = !sections.length
  const hol = holidayOn(tasks, d)
  return {
    title,
    subtitle: [hol && `Holiday · ${hol.name}`, ...c].filter(Boolean).join(' · ') || 'A clear day for R&D',
    sections,
    note: empty && !hol ? 'Nothing on the R&D plan.' : null,
    alt: `${title.split(' · ')[0]}: ${hol ? `holiday (${hol.name}) · ` : ''}${items.length ? items.join(' · ') : 'nothing on the R&D plan'}${overdue.length ? ` · ${overdue.length} overdue` : ''}`,
  }
}

export function weekCard(tasks, { from, to, which }, today) {
  const w = rangeItems(tasks, from, to)
  const pvLotsN = w.lots.filter(l => l.pv).length, rdN = w.lots.length - pvLotsN
  const what = [pvLotsN && plural(pvLotsN, 'PV lot'), rdN && plural(rdN, 'R&D-line product'), w.own.length && plural(w.own.length, 'task')].filter(Boolean)
  const span = from === to ? dd(from) : `${dd(from)} – ${dd(to)}`
  const title = which === 'next' ? 'Next week' : from === today ? 'Rest of this week' : 'This week'
  const items = [...w.lots.map(l => `${briefOf(l)} ${l.flow}`), ...w.own.map(t => t.title)]
  return {
    title,
    subtitle: [span, ...what].join(' · '),
    sections: w.rows.length ? [{ rows: w.rows }] : [],
    note: w.rows.length ? null : 'Nothing on the R&D plan these days.',
    alt: `${title}: ${items.length ? items.join(' · ') : 'nothing on the R&D plan'}${w.clashDays.length ? ` · ⚠ clash ${w.clashDays.map(y => weekday(y.d)).join(', ')}` : ''}`,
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
  const btn = n => ({ button: { label: n.length > 20 ? `${n.slice(0, 19)}…` : n, text: n }, text: n })
  const sections = []
  if (pvShown.length) sections.push({ label: 'PV products · running or coming up', rows: pvShown.map(btn) })
  if (regShown.length) sections.push({ label: 'Regular products', rows: regShown.map(btn) })
  const total = pvShown.length + regShown.length
  const what = filter === 'pv' ? 'PV only' : filter === 'regular' ? 'Regular only' : null
  return {
    title: 'Products',
    subtitle: total
      ? [plural(total, 'product'), pvShown.length && `${pvShown.length} PV`, regShown.length && `${regShown.length} regular`, what, q && `"${q}"`].filter(Boolean).join(' · ')
      : 'Nothing matches',
    sections,
    note: total ? 'Tap a product for what is next. Type "products cream" to filter by name.' : `No product matches${q ? ` "${q}"` : ''}.`,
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
    note: rows.length ? null : 'R&D is never needed in two places at once.',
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
    title: 'Ask Orbit',
    subtitle: 'WorkLog · the R&D plan',
    sections: [{
      rows: [
        { bold: 'today · tomorrow · fri · 4 dec', sub: "One day: PV steps, R&D line, your tasks" },
        { bold: 'this week · next week', sub: 'The days grouped by lot' },
        { bold: 'banocinoral · lebrex pv2 · lot 04', sub: "What's next for a product or lot" },
        { bold: 'pv lots', sub: 'PV lots running or coming up' },
        { bold: 'products · products cream', sub: 'Every product as buttons, PV apart from regular; add a word to filter' },
        { bold: 'tasks · clashes', sub: 'Your open tasks · days R&D is needed twice' },
      ],
    }],
    note: 'Thai works too: วันนี้ · พรุ่งนี้ · สัปดาห์นี้ · สัปดาห์หน้า',
    alt: 'Ask Orbit: today, tomorrow, this week, next week, a product or lot, pv lots, tasks',
  }
}

export function answer(intent, tasks, today) {
  switch (intent.kind) {
    case 'day': return dayCard(tasks, intent.date, today)
    case 'week': return weekCard(tasks, intent, today)
    case 'lots': return lotsCard(tasks, today)
    case 'products': return productsCard(tasks, intent, today)
    case 'tasks': return tasksCard(tasks, today)
    case 'clashes': return clashesCard(tasks, today)
    case 'lot': return lotCard(tasks, intent.q, today)
    default: return helpCard()
  }
}

// The buttons under every answer (LINE quick reply: tap = sends that word).
// 10 base buttons (LINE allows 13, labels up to 20 characters):
//   Today Tomorrow This week Next week [Pick a date] PV lots Products Tasks Clashes Help
// "Pick a date" opens LINE's calendar and comes back as a postback (api/orbit.js).
// A day card leads with ◀ Prev day / Next day ▶; the products card swaps its own
// button for the PV / Regular / All filters.
const msg = (label, text) => ({ type: 'action', action: { type: 'message', label, text } })
export function quickReply(intent = {}, today) {
  const picker = { type: 'action', action: { type: 'datetimepicker', label: 'Pick a date', data: 'pick', mode: 'date', ...((intent.date || today) && { initial: intent.date || today }) } }
  const base = [msg('Today', 'today'), msg('Tomorrow', 'tomorrow'), msg('This week', 'this week'), msg('Next week', 'next week'), picker, msg('PV lots', 'pv lots'), msg('Products', 'products'), msg('Tasks', 'tasks'), msg('Clashes', 'clashes'), msg('Help', 'help')]
  let lead = []
  if (intent.kind === 'day' && intent.date) {
    const step = (label, to) => ({ type: 'action', action: { type: 'postback', label, data: `day=${to}`, displayText: dd(to) } })
    lead = [step('◀ Prev day', addDays(intent.date, -1)), step('Next day ▶', addDays(intent.date, 1))]
  }
  if (intent.kind === 'products') {
    return { items: [msg('PV only', 'products pv'), msg('Regular only', 'products regular'), msg('All', 'products'), ...base.filter(i => i.action.label !== 'Products')] }
  }
  return { items: [...lead, ...base] }
}
