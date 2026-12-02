// What counts as R&D's business, shared by the app (src/) and the server
// (api/digest). Pure functions over work_tasks rows; no state, no DOM.
import { STEPS } from './depts.js'

export const isSheet = t => t.source === 'sheet'
export const isOwn = t => t.source === 'manual'
export const isPvStep = t => isSheet(t) && t.type === 'pv_lot'
// Runs on the sheet's 'RD' machine line — production, but R&D's business.
export const isRdLine = t => isSheet(t) && (t.sheet_path || '').includes('R&D line')
export const isOpen = t => t.status === 'pending' || t.status === 'in_progress'
export const startOf = t => (t.start_date && t.due_date && t.start_date < t.due_date ? t.start_date : t.due_date)
export const onDay = (t, d) => !!t.due_date && startOf(t) <= d && d <= t.due_date
// Sheet names can carry a Thai prefix ('prepare coating solution …'): drop it.
export const nameOf = t => (isSheet(t) ? (t.product_name || t.title || '').replace(/^[^A-Za-z0-9]+/, '').trim() : (t.title || '').trim())
// The sheet adds notes after a "/" ('BANOCINORAL 50x1g (04) PV1/Cal เครื่องชั่ง',
// balance calibration before the fill). lotName is the product before it,
// sheetNote the rest ('Cal เครื่องชั่ง', 'clean · Cal เครื่องชั่ง').
export const lotName = t => nameOf(t).split('/')[0].trim()
export const sheetNote = t => nameOf(t).split('/').slice(1).map(s => s.trim()).filter(Boolean).join(' · ')

const live = t => !t.sheet_removed_at
const short = t => `${nameOf(t)}${t.step ? ` (${t.step})` : ''}`

// The room a plan row runs in: its step + line ('Mix · line 1', 'Coat',
// 'Tab · R&D line'). Disp rows carry no step label.
export const roomOf = t => t.sheet_path || t.step || 'Disp'

// R&D's PV steps and R&D-line runs on day d.
const rdPlan = (tasks, d) => tasks.filter(t => live(t) && t.due_date && onDay(t, d)
  && ((isPvStep(t) && t.status !== 'deferred') || (isRdLine(t) && !isPvStep(t))))

// Clashes on day d: two different lots booked into the same room. (R&D in
// several rooms at once is fine: two people can split it. See splitOn.)
export function clashesOn(tasks, d) {
  const byRoom = new Map()
  for (const t of rdPlan(tasks, d)) {
    const room = roomOf(t)
    if (!byRoom.has(room)) byRoom.set(room, [])
    byRoom.get(room).push(t)
  }
  const out = []
  for (const [room, list] of byRoom) {
    const lots = new Set(list.map(lotName))
    if (lots.size >= 2) out.push({ kind: 'room', room, tasks: list, text: `${lots.size} lots in ${room}: ${list.map(short).join(', ')}` })
  }
  return out
}

// Split day: R&D needed in two or more rooms on day d (no alert; the two of
// you take one each). null when it's one room or none.
export function splitOn(tasks, d) {
  const list = rdPlan(tasks, d)
  const rooms = [...new Set(list.map(roomOf))]
  return rooms.length >= 2 ? { rooms, tasks: list, text: `Split day: ${rooms.join(' + ')}` } : null
}

// R&D items on day d, split the way the digest shows them.
export function rdDay(tasks, d) {
  const on = tasks.filter(t => live(t) && onDay(t, d))
  const own = on.filter(t => isOwn(t) && isOpen(t))
  return {
    pv: on.filter(t => isPvStep(t) && t.status !== 'deferred'),
    rdLine: on.filter(t => isRdLine(t) && !isPvStep(t)),
    tasks: own.filter(t => t.type !== 'meeting'),
    meetings: own.filter(t => t.type === 'meeting'),
    clashes: clashesOn(tasks, d),
    split: splitOn(tasks, d),
  }
}

// Production-plan steps whose date has passed happened as planned — nobody
// ticks them off. Show them as done (display only; the row isn't changed)
// unless a status was set by hand.
export const autoDone = (r, today) => (r.source === 'sheet' && r.status === 'pending' && r.due_date && r.due_date < today
  ? { ...r, status: 'done', auto_done: true } : r)

const stepRank = s => { const i = STEPS.indexOf(s); return i === -1 ? -1 : i }

// PV lots: sheet pv_lot rows grouped into one card per product + lot.
// Active/upcoming first (by next date), finished ones after.
export function pvLots(tasks, today) {
  const lots = new Map()
  for (const t of tasks) {
    if (t.type !== 'pv_lot' || !isSheet(t)) continue
    // Steps can carry a Thai prefix (e.g. 'prepare coating solution …') — group on the product itself.
    const name = lotName(t)
    const key = `${name}|${t.lot_number || ''}`
    if (!lots.has(key)) lots.set(key, { key, name, lot: t.lot_number, steps: [] })
    lots.get(key).steps.push(t)
  }
  const out = [...lots.values()].map(l => {
    l.steps.sort((a, b) => (a.due_date || '').localeCompare(b.due_date || '') || stepRank(a.step) - stepRank(b.step))
    l.first = l.steps[0]?.due_date
    l.last = l.steps[l.steps.length - 1]?.due_date
    l.done = l.steps.filter(s => s.status === 'done').length
    return l
  })
  return out.sort((a, b) => ((a.last < today) - (b.last < today)) || (a.last < today ? b.last.localeCompare(a.last) : a.first.localeCompare(b.first)))
}

// Text search over title, product, lot, notes and sheet path; newest first.
export function searchTasks(tasks, q) {
  const s = String(q || '').trim().toLowerCase()
  if (!s) return []
  return tasks.filter(t => [t.title, t.product_name, t.lot_number, t.notes, t.sheet_path]
    .some(v => v && String(v).toLowerCase().includes(s)))
    .sort((a, b) => (b.due_date || '').localeCompare(a.due_date || ''))
    .slice(0, 200)
}

// The app's Search page. Every row is in exactly one bucket:
// mine = your own tasks, rd = PV steps + R&D-line runs, prod = the rest of the sheet.
export const searchKind = t => isOwn(t) ? 'mine' : (isPvStep(t) || isRdLine(t)) ? 'rd' : 'prod'
// Upcoming = today or later (an undated task is still to do); past = before today.
export const isUpcoming = (t, today) => !t.due_date || t.due_date >= today
// Upcoming first, soonest at the top; then past, most recent first; undated
// tasks end the upcoming part.
export function byUpcoming(today) {
  return (a, b) => {
    const ua = isUpcoming(a, today), ub = isUpcoming(b, today)
    if (ua !== ub) return ua ? -1 : 1
    if (ua) return (a.due_date || '9').localeCompare(b.due_date || '9')
    return b.due_date.localeCompare(a.due_date)
  }
}
// kind: null (everything) | mine | rd | prod. when: all | upcoming | past.
// counts = matches per kind under the current time filter, for the chips.
export function searchResults(tasks, q, { kind = null, when = 'all', today }) {
  const s = String(q || '').trim().toLowerCase()
  const counts = { mine: 0, rd: 0, prod: 0 }
  if (!s) return { items: [], counts, total: 0 }
  const timed = tasks.filter(t => [t.title, t.product_name, t.lot_number, t.notes, t.sheet_path]
    .some(v => v && String(v).toLowerCase().includes(s)))
    .filter(t => when === 'all' || (when === 'upcoming') === isUpcoming(t, today))
  for (const t of timed) counts[searchKind(t)]++
  const items = timed.filter(t => !kind || searchKind(t) === kind).sort(byUpcoming(today))
  return { items: items.slice(0, 200), counts, total: items.length }
}
