// The messages Orbit (LINE) and the Windows pop-ups carry, built once as a
// plain model and rendered two ways: a LINE card (lib/lineCards.js) and plain
// text for the pop-up. Shared by the desktop app and api/digest.
//
// Model: { title, subtitle, sections: [{ label?, title?, rows }], note?, alt, tone? }
// A row is one of:
//   { name, pv?, step?, lot?, color?, sum?, lines?, small? }
//        an activity: drug name big, PV / step / lot tags, then small type:
//        sum (one-line summary), lines ([{ label, was?, now?, tag?, tone? }],
//        one per step: old date struck through → new date), small (date, note)
//   { bold, sub?, tone? }        bold line, small detail line(s) under it
//   { text, tone? }              plain line
// tone: 'good' | 'bad' | 'warn' | 'muted'
//
// The blocks (activityRow, lotRows, dayList, dayItems …) are exported so a
// future "ask Orbit" chat can answer "what's on today" with the same cards.
import { addDays, weekday, weekdayLong, shortDate, fromStr, relHint } from '../src/dates.js'
import { rdDay, isOwn, isOpen, startOf, lotName, sheetNote } from './rd.js'
import { holidayOn } from './holidays.js'
import { groupChanges, describeGroup, shiftOf, splitPv, dateRange } from './changeGroups.js'
import { DEPT_BY_KEY, STEPS } from './depts.js'

const dd = d => `${weekday(d)} ${shortDate(d)}`
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const TYPE = { rd_experiment: 'Experiment', document: 'Document', task: 'Task', pv_lot: 'PV prep', meeting: 'Meeting' }
// The sheet's step, or the department when a row has none (dispensing rows never do)
const DEPT = { disp: 'Dispensing', tablets: 'Tablets', cream: 'Cream', liquid: 'Liquid', packing: 'Packing', rd: 'R&D' }
const stepName = t => t.step || DEPT[t.section] || null
const colorOf = section => DEPT_BY_KEY[section]?.color || null
const stepRank = s => { const i = STEPS.indexOf(s); return i === -1 ? STEPS.length : i }

// 'Lebrex 200 10x10's (03) PV2' → { name: 'Lebrex 200 10x10's', pv: 'PV2' }:
// the lot number goes in its own tag, so it leaves the name.
export function product(full) {
  const { title, pv } = splitPv(full)
  return { name: title.replace(/\s*\([^)]*\)\s*$/, '').trim() || title, pv }
}
// For the one-line phone notification: no pack size ('Lebrex 200 PV2').
const brief = name => name.replace(/\s+\d+\s*[x×]\s*\d+\S*/gi, '').trim() || name
const briefOf = r => [brief(r.name), r.pv].filter(Boolean).join(' ')
const label = r => `${briefOf(r)}${r.step ? ` ${r.step}` : ''}${r.lot ? ` · Lot ${r.lot}` : ''}`

// The sheet's note after "/": calibration happens before the step.
const noteText = n => (/^cal\b/i.test(n) ? `${n} first` : `Note: ${n}`)

// "Tue 8, Wed 9 Dec", "Wed 30 Dec, Fri 1 Jan"; 3+ days in a row become a
// range: "Tue 8 – Fri 11 Dec", "Wed 30 Dec – Fri 1 Jan".
export function dayList(dates) {
  const s = [...new Set(dates.filter(Boolean))].sort()
  const runs = []
  for (const d of s) {
    const r = runs[runs.length - 1]
    if (r && addDays(r[1], 1) === d) r[1] = d
    else runs.push([d, d])
  }
  const items = runs.flatMap(([a, b]) => (a === b ? [[a, a]] : addDays(a, 1) === b ? [[a, a], [b, b]] : [[a, b]]))
  const day = d => `${weekday(d)} ${+d.slice(8, 10)}`
  return items.map(([a, b], i) => {
    const monthEnds = i === items.length - 1 || items[i + 1][0].slice(0, 7) !== b.slice(0, 7)
    const start = a === b ? '' : `${a.slice(0, 7) === b.slice(0, 7) ? day(a) : dd(a)} – `
    return `${start}${monthEnds ? dd(b) : day(b)}`
  }).join(', ')
}

// One plan row (PV step or R&D-line run) as an activity.
export function activityRow(t, { small } = {}) {
  const p = product(lotName(t))
  const note = sheetNote(t)
  return {
    name: p.name, pv: t.type === 'pv_lot' ? p.pv : null, step: stepName(t), lot: t.lot_number || null,
    color: colorOf(t.section), small: [small, note && noteText(note)].filter(Boolean).join(' · ') || undefined,
  }
}

// Several days of plan rows, one activity per lot: each step with its days.
export function lotRows(rows) {
  const lots = new Map()
  for (const t of [...rows].sort((a, b) => a.due_date.localeCompare(b.due_date))) {
    const k = `${lotName(t)}|${t.lot_number || ''}`
    if (!lots.has(k)) lots.set(k, { t, steps: new Map() })
    const steps = lots.get(k).steps
    const s = stepName(t) || 'Step'
    if (!steps.has(s)) steps.set(s, { dates: [], notes: new Set() })
    steps.get(s).dates.push(t.due_date)
    if (sheetNote(t)) steps.get(s).notes.add(noteText(sheetNote(t)))
  }
  return [...lots.values()].map(({ t, steps }) => {
    const p = product(lotName(t))
    const list = [...steps.entries()].map(([s, v]) => ({ label: s, now: [dayList(v.dates), ...v.notes].join(' · ') }))
    return {
      name: p.name, pv: t.type === 'pv_lot' ? p.pv : null, lot: t.lot_number || null, color: colorOf(t.section), lines: list,
      // for the notification: 'Disp → Capsule'
      flow: list.length > 1 ? `${list[0].label} → ${list[list.length - 1].label}` : list[0].label,
    }
  })
}

const clashLine = (c, when) => `⚠ ${when}: ${c.tasks.length} lots in ${c.room} (${c.tasks.map(t => briefOf(activityRow(t))).join(', ')})`

// ── Plain text (Windows pop-up) ──
export function toPlain(m) {
  const lines = []
  if (m.subtitle) lines.push(m.subtitle)
  for (const s of m.sections) {
    if (s.label || s.title) lines.push(s.title || s.label.toUpperCase())
    for (const r of s.rows) {
      if (r.name) {
        lines.push(`• ${[r.name, r.pv, r.step, r.lot && `Lot ${r.lot}`].filter(Boolean).join(' · ')}${r.sum ? ` — ${r.sum}` : ''}${r.small ? ` — ${r.small}` : ''}`)
        for (const l of r.lines || []) lines.push(`   ${l.label}: ${[l.was && `${l.was} →`, l.now, l.tag].filter(Boolean).join(' ')}`)
        continue
      }
      const main = [r.bold, r.text].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
      lines.push(`• ${main}${r.sub ? ` — ${r.sub.replace(/\n/g, ', ')}` : ''}`)
    }
  }
  if (m.note) lines.push(m.note)
  return { title: m.title, body: lines.join('\n') }
}

// ── Daily digest ──
const WEEKEND = [
  'Enjoy your weekend 🌿', 'Weekend mode on ☀️', 'Time to recharge 🔋', 'Have an easy weekend ☕',
  'Rest up, see you Monday 🌙', 'Slow morning, good weekend 🍃', 'Off the clock today 🎈',
]
const daySerial = d => Math.round(fromStr(d).getTime() / 86400000)

// One day's R&D business as sections, and the items for the notification line.
export function dayItems(x) {
  const pv = x.pv.map(t => activityRow(t))
  const rd = x.rdLine.map(t => activityRow(t))
  const sections = []
  if (pv.length) sections.push({ label: 'PV steps', rows: pv })
  if (rd.length) sections.push({ label: 'R&D line', rows: rd })
  if (x.tasks.length) sections.push({ label: 'Your tasks', rows: x.tasks.map(t => ({ bold: t.title, sub: [TYPE[t.type] !== 'Task' && TYPE[t.type], t.start_date && t.start_date < t.due_date && `until ${dd(t.due_date)}`].filter(Boolean).join(' · ') || undefined })) })
  if (x.meetings.length) sections.push({ label: 'Meetings', rows: x.meetings.map(t => ({ bold: t.title })) })
  if (x.clashes.length) sections.push({ rows: x.clashes.map(c => ({ text: clashLine(c, 'Today'), tone: 'warn' })) })
  else if (x.split) sections.push({ rows: [{ text: x.split.text, tone: 'muted' }] })
  const items = [...pv.map(label), ...rd.map(r => `R&D line ${label(r)}`), ...x.tasks.map(t => t.title), ...x.meetings.map(t => t.title)]
  return { sections, items }
}
export const counts = x => [
  x.pv.length && plural(x.pv.length, 'PV step'),
  x.rdLine.length && plural(x.rdLine.length, 'R&D-line run'),
  x.tasks.length && plural(x.tasks.length, 'task'),
  x.meetings.length && plural(x.meetings.length, 'meeting'),
].filter(Boolean)
const isEmpty = x => !x.pv.length && !x.rdLine.length && !x.tasks.length && !x.meetings.length

// Mon–Sun after today: PV and R&D-line rows grouped by lot, your own items
// with their day, and one line for the days that clash.
export const weekAhead = (tasks, today) => rangeItems(tasks, addDays(today, 1), addDays(today, 6))

// The same for any days from..to (both included): Orbit chat's "this week".
export function rangeItems(tasks, from, to) {
  const plan = [], own = [], clashDays = [], splitDays = [], holidays = []
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const hol = holidayOn(tasks, d)
    const dow = fromStr(d).getDay()
    if (hol && dow !== 0 && dow !== 6) holidays.push({ d, name: hol.name })
    const y = rdDay(tasks, d)
    plan.push(...y.pv, ...y.rdLine)
    // a task spanning several days shows once, on the day it's due
    own.push(...y.tasks.filter(t => t.due_date === d), ...y.meetings)
    if (y.clashes.length) clashDays.push({ d, c: y.clashes })
    else if (y.split) splitDays.push(d)
  }
  const lots = lotRows(plan)
  const rows = [...lots, ...own.map(t => ({ bold: t.title, sub: dd(t.due_date) })), ...holidays.map(h => ({ text: `Holiday ${dd(h.d)} · ${h.name}`, tone: 'muted' }))]
  if (splitDays.length) rows.push({ text: `Split day${splitDays.length > 1 ? 's' : ''} ${dayList(splitDays)}: R&D in more than one room`, tone: 'muted' })
  if (clashDays.length) rows.push({ text: `⚠ ${dayList(clashDays.map(x => x.d))}: two lots in the same room`, tone: 'warn' })
  return { lots, own, clashDays, splitDays, holidays, rows }
}

// tasks: work_tasks rows; today: 'YYYY-MM-DD' (Bangkok). Returns the model,
// or null when nothing should go out (weekend message switched off).
export function buildDigest(tasks, today, { weekend = true } = {}) {
  const dow = fromStr(today).getDay()
  const x = rdDay(tasks, today)
  const { sections, items } = dayItems(x)
  const hol = holidayOn(tasks, today)

  // A company holiday on a weekday reads like a weekend (same switch);
  // a Monday holiday still brings the week ahead.
  if (hol && dow >= 2 && dow <= 5) {
    if (!weekend) return null
    const title = `Holiday · ${dd(today)}`
    return {
      title, subtitle: hol.name, sections,
      note: isEmpty(x) ? 'Nothing planned for R&D today.' : null,
      alt: `Company holiday (${hol.name})${isEmpty(x) ? '' : ` · today: ${items.join(' · ')}`}`,
    }
  }

  if (dow === 0 || dow === 6) {
    if (!weekend) return null
    const title = WEEKEND[daySerial(today) % WEEKEND.length]
    return {
      title, subtitle: `${weekdayLong(today)} ${shortDate(today)}${hol ? ` · ${hol.name}` : ''}`, sections,
      note: isEmpty(x) ? 'Nothing planned for R&D today.' : null,
      alt: isEmpty(x) ? `${title} · nothing planned for R&D` : `${title} · today: ${items.join(' · ')}`,
    }
  }

  const overdue = tasks.filter(t => isOwn(t) && isOpen(t) && t.due_date && t.due_date < today && !t.sheet_removed_at)
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
  if (overdue.length) sections.push({ label: 'Overdue', rows: overdue.map(t => ({ bold: t.title, sub: `was due ${dd(t.due_date)}`, tone: 'bad' })) })
  const c = counts(x)
  const tail = `${x.clashes.length ? ' · ⚠ clash' : ''}${overdue.length ? ` · ${overdue.length} overdue` : ''}`

  // Monday: the rest of the week, one block per lot.
  if (dow === 1) {
    const w = weekAhead(tasks, today)
    sections.push({ label: 'Week ahead', rows: w.rows.length ? w.rows : [{ text: 'Nothing else planned for R&D this week.', tone: 'muted' }] })
    const pvLots = w.lots.filter(l => l.pv).length, rdLots = w.lots.length - pvLots
    const week = [pvLots && `${plural(pvLots, 'PV lot')} this week`, rdLots && `${plural(rdLots, 'R&D-line product')} this week`].filter(Boolean)
    const weekItems = [...w.lots.map(l => `${briefOf(l)} ${l.flow}`), ...w.own.map(t => t.title)]
    const clash = w.clashDays.length ? ` · ⚠ clash ${w.clashDays.map(y => weekday(y.d)).join(', ')}` : ''
    return {
      title: `Week of ${dd(today)}`,
      subtitle: [hol ? `Holiday today · ${hol.name}` : c.length ? c.join(' · ') : 'Nothing for R&D today', ...(hol && c.length ? c : []), ...week].join(' · '),
      sections,
      note: null,
      alt: [items.length && `Today: ${items.join(' · ')}${tail}`, weekItems.length && `This week: ${weekItems.join(' · ')}${clash}`].filter(Boolean).join(' · ') || 'Nothing on the R&D plan this week',
    }
  }

  return {
    title: `Today · ${dd(today)}`,
    subtitle: c.length ? c.join(' · ') : 'A clear day for R&D',
    sections,
    note: isEmpty(x) && !overdue.length ? 'Nothing on the R&D plan today.' : null,
    // The phone's notification shows only this line: name every item.
    alt: `Today: ${items.length ? items.join(' · ') : 'nothing on the R&D plan'}${tail}`,
  }
}

// ── Plan changes ──
// One activity per lot: a summary in the app's words, then each step with
// its old date struck through → the new one. Every upcoming change is listed.
function changeLines(items) {
  const by = new Map()
  const when = c => c.to || c.from
  for (const c of [...items].sort((a, b) => when(a).localeCompare(when(b)) || stepRank(a.step) - stepRank(b.step))) {
    const k = `${c.kind}|${c.step || ''}|${c.kind === 'note' ? c.note || '' : ''}`
    if (!by.has(k)) by.set(k, { c, from: [], to: [] })
    by.get(k).from.push(c.from); by.get(k).to.push(c.to)
  }
  return [...by.values()].map(({ c, from, to }) => {
    const lab = c.step || 'Step'
    if (c.kind === 'moved') return { label: lab, was: dayList(from), now: dayList(to) }
    if (c.kind === 'removed') return { label: lab, was: dayList(from), tag: 'removed', tone: 'bad' }
    if (c.kind === 'note') return { label: lab, now: `${dayList(to)} · ${c.note || 'note removed'}` }
    return { label: lab, now: dayList(to), tag: 'new', tone: 'good' }
  })
}
const alertOf = (g, r) => {
  const moved = g.items.filter(c => c.kind === 'moved' && c.from && c.to)
  const added = g.items.filter(c => c.kind === 'added'), removed = g.items.filter(c => c.kind === 'removed')
  const what = moved.length ? `${shiftOf(moved)} to ${dateRange(moved.map(c => c.to))}`
    : added.length ? `new on ${dateRange(added.map(c => c.to))}`
      : removed.length ? `${plural(removed.length, 'step')} removed`
        : `note on ${dayList(g.items.map(c => c.to))}`
  return `${briefOf(r)} ${what}`
}

// changes: from lib/planDiff.js diffPlan() (upcoming only).
export function planChangeMessage(changes) {
  const groups = groupChanges(changes)
  const rows = groups.map(g => {
    const p = product(g.name)
    const r = { name: p.name, pv: g.items.some(c => c.pv) ? p.pv : null, lot: g.lot, color: colorOf(g.items.find(c => c.section)?.section), sum: describeGroup(g.items, { ranges: false }), lines: changeLines(g.items) }
    return { r, alert: alertOf(g, r) }
  })
  const n = k => changes.filter(c => c.kind === k).length
  const what = [
    plural(groups.length, 'lot'),
    n('moved') && `${plural(n('moved'), 'step')} moved`,
    n('added') && `${n('added')} new`,
    n('removed') && `${n('removed')} removed`,
    n('note') && plural(n('note'), 'note'),
  ].filter(Boolean).join(' · ')
  return {
    title: 'Plan changed',
    subtitle: what,
    tone: 'warn',
    sections: rows.length ? [{ rows: rows.map(x => x.r) }] : [],
    note: rows.length ? null : 'Nothing upcoming changed.',
    alt: `Plan changed: ${rows.map(x => x.alert).join(' · ') || 'nothing upcoming'}`,
  }
}

// ── Reminders (per task, from reminders.js) ──
// items: [{ title, body, task? }] fired together. With the task the card shows
// it as an activity; without (an older caller) as a bold line.
export function reminderMessage(items) {
  // 'Tomorrow · Wed 2 Dec' (reminders fire up to a week ahead)
  const when = t => { const s = startOf(t), h = relHint(s); return h ? `${h[0].toUpperCase()}${h.slice(1)} · ${dd(s)}` : dd(s) }
  const rows = items.map(i => (i.task && i.task.source === 'sheet' ? activityRow(i.task, { small: when(i.task) }) : { bold: i.title, sub: i.body }))
  const alts = items.map((i, k) => (rows[k].name ? `${label(rows[k])} · ${dd(startOf(i.task))}` : `${i.title} — ${i.body}`))
  return {
    title: items.length > 1 ? `${items.length} reminders` : 'Reminder',
    subtitle: null,
    sections: [{ rows }],
    note: null,
    alt: `${items.length > 1 ? 'Reminders: ' : 'Reminder: '}${alts.join(' · ')}`,
  }
}

export { dd as dayLabel, startOf, plural, briefOf, colorOf, stepName, noteText }
