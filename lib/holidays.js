// Company holidays: the days APm is closed besides weekends.
//
// Two sources, the sheet first:
//  1. The production sheet. On a holiday the planner greys the day out and
//     writes its name across it ('วันปิยมหาราช', 'วันหยุดชดเชยวันพ่อแห่งชาติ');
//     the parser reads that as a production row with a Thai-only name. Those
//     rows are holidays, not production.
//  2. The printed company calendar (scans in Everything\Pictures\APm Holiday
//     Calendar), for days the sheet hasn't reached yet. Holidays can be
//     switched later; the sheet then says so, and wins: a calendar day the
//     sheet plans work on without a holiday name is no holiday any more.
import { isSheet } from './rd.js'

// From the company calendar ('วันหยุดตามประเพณี'), as printed.
export const COMPANY_HOLIDAYS = {
  // 2569 / 2026 (announced 6 Jan 2026)
  '2026-01-01': 'วันขึ้นปีใหม่',
  '2026-01-02': 'วันหยุดราชการ (กรณีพิเศษ)',
  '2026-03-03': 'วันมาฆบูชา',
  '2026-04-06': 'วันจักรี',
  '2026-04-13': 'วันสงกรานต์',
  '2026-04-14': 'วันสงกรานต์',
  '2026-04-15': 'วันสงกรานต์',
  '2026-05-01': 'วันแรงงานแห่งชาติ',
  '2026-06-01': 'ชดเชยวันวิสาขบูชา',
  '2026-08-12': 'วันแม่แห่งชาติ',
  '2026-10-23': 'วันปิยมหาราช',
  '2026-10-26': 'วันคล้ายวันสวรรคต ร.9',
  '2026-12-07': 'วันออกพรรษา',
  '2026-12-31': 'วันสิ้นปี',
  // 2570 / 2027 (announced 2 Nov 2026)
  '2027-01-01': 'วันขึ้นปีใหม่',
  '2027-01-04': 'วันหยุดปีใหม่',
  '2027-02-22': 'ชดเชยวันมาฆบูชา',
  '2027-04-13': 'วันสงกรานต์',
  '2027-04-14': 'วันสงกรานต์',
  '2027-04-15': 'วันสงกรานต์',
  '2027-05-03': 'ชดเชยวันแรงงานแห่งชาติ',
  '2027-05-04': 'วันฉัตรมงคล',
  '2027-07-19': 'ชดเชยวันอาสาฬหบูชา',
  '2027-07-28': 'วันเฉลิมพระชนมพรรษา ร.10',
  '2027-08-12': 'วันแม่แห่งชาติ',
  '2027-10-25': 'ชดเชยวันปิยมหาราช',
  '2027-12-06': 'ชดเชยวันพ่อแห่งชาติ',
  '2027-12-31': 'วันสิ้นปี',
}

// A sheet cell that names a holiday: Thai only (no product name, lot or
// code), starting with "วัน…" (day) or saying "หยุด" (off). A digit is allowed
// for the year ('วันหยุดขึ้นปีใหม่ 2027'). "TC-mycin … ห้ามหยุด" has Latin, so no.
const NAME = t => (t.product_name || '').trim()
export const isHolidayRow = t => {
  if (!isSheet(t) || t.type === 'pv_lot') return false
  const n = NAME(t)
  return !!n && !/[A-Za-z]/.test(n) && /^(ชดเชย)?วัน|หยุด/.test(n)
}

// date → { name, from: 'sheet' | 'calendar' }. tasks: work_tasks rows
// covering the days asked about (the sheet rows decide over the calendar).
export function holidayMap(tasks) {
  const out = new Map()
  const worked = new Set()
  for (const t of tasks) {
    if (!isSheet(t) || t.sheet_removed_at || !t.due_date) continue
    if (isHolidayRow(t)) { if (!out.has(t.due_date)) out.set(t.due_date, { name: NAME(t), from: 'sheet' }) }
    else worked.add(t.due_date)
  }
  for (const [d, name] of Object.entries(COMPANY_HOLIDAYS)) {
    if (!out.has(d) && !worked.has(d)) out.set(d, { name, from: 'calendar' })
  }
  return out
}

// Memoised per tasks array (the app re-renders often; the list changes rarely).
const memo = new WeakMap()
export function holidayOn(tasks, d) {
  let m = memo.get(tasks)
  if (!m) { m = holidayMap(tasks); memo.set(tasks, m) }
  return m.get(d) || null
}
