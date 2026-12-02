import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COMPANY_HOLIDAYS, isHolidayRow, holidayMap } from '../lib/holidays.js'
import { buildDigest, rangeItems } from '../lib/messages.js'
import { fromStr } from '../src/dates.js'

const sheet = o => ({ source: 'sheet', status: 'pending', type: 'production', section: 'tablets', step: 'Coat', ...o })

test('company calendar: every holiday is a weekday', () => {
  for (const d of Object.keys(COMPANY_HOLIDAYS)) {
    const g = fromStr(d).getDay()
    assert.ok(g !== 0 && g !== 6, `${d} falls on a weekend`)
  }
})

test('the sheet\'s holiday names are holidays; product rows with Thai notes are not', () => {
  assert.ok(isHolidayRow(sheet({ product_name: 'วันปิยมหาราช' })))
  assert.ok(isHolidayRow(sheet({ product_name: 'วันหยุดขึ้นปีใหม่ 2027' })))
  assert.ok(isHolidayRow(sheet({ product_name: 'วันหยุดชดเชยวันพ่อแห่งชาติ' })))
  assert.ok(!isHolidayRow(sheet({ product_name: "TC-mycin 2x5's (19) ห้ามหยุดแล้ว / ปรับแผนใหม่" })))
  assert.ok(!isHolidayRow(sheet({ product_name: 'เตรียมน้ำยาเคลือบ P-400 (57)' })))
  assert.ok(!isHolidayRow({ source: 'manual', title: 'วันหยุด', product_name: 'วันหยุด' }))
})

test('the sheet wins over the calendar', () => {
  const m = holidayMap([
    sheet({ due_date: '2026-12-07', product_name: 'วันหยุดชดเชยวันพ่อแห่งชาติ' }), // renamed
    sheet({ due_date: '2027-01-04', product_name: 'วันหยุดขึ้นปีใหม่ 2027' }),
    sheet({ due_date: '2027-02-22', product_name: "P-400 50x10's (C) (60)" }), // work planned: holiday moved
    sheet({ due_date: '2026-12-08', product_name: 'วันพิเศษ', sheet_removed_at: '2026-12-01' }), // retired row
  ])
  assert.deepEqual(m.get('2026-12-07'), { name: 'วันหยุดชดเชยวันพ่อแห่งชาติ', from: 'sheet' })
  assert.equal(m.get('2027-01-04').from, 'sheet')
  assert.deepEqual(m.get('2027-01-01'), { name: 'วันขึ้นปีใหม่', from: 'calendar' })
  assert.equal(m.get('2027-02-22'), undefined)
  assert.equal(m.get('2026-12-08'), undefined)
})

test('digest: a weekday holiday reads like a weekend, the week ahead lists holidays', () => {
  const tasks = [sheet({ due_date: '2026-12-31', product_name: 'วันหยุดขึ้นปีใหม่ 2027' })]
  const m = buildDigest(tasks, '2026-12-31')
  assert.equal(m.title, 'Holiday · Thu 31 Dec')
  assert.equal(m.subtitle, 'วันหยุดขึ้นปีใหม่ 2027')
  assert.equal(buildDigest(tasks, '2026-12-31', { weekend: false }), null, 'follows the weekend switch')
  const w = rangeItems(tasks, '2026-12-28', '2027-01-03')
  assert.deepEqual(w.holidays.map(h => h.d), ['2026-12-31', '2027-01-01'])
  assert.ok(w.rows.some(r => r.text === 'Holiday Fri 1 Jan 2027 · วันขึ้นปีใหม่'))
})
