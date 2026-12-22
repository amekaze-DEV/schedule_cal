import { describe, expect, it } from 'vitest'
import { createSeedData } from '../src/core/seed'
import { enforceScheduleRowLimit, MAX_SCHEDULE_ROWS } from '../src/core/storage'
import type { ScheduleRow } from '../src/core/types'

function makeRow(minutes: number, gradeId: string): ScheduleRow {
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0')
  const mm = String(minutes % 60).padStart(2, '0')
  return {
    id: `row-${minutes}`,
    endTime: `2026-01-01T${hh}:${mm}`,
    gradeId,
    plannedQty: 100,
    transitionQty: null,
    transitionManual: false,
    load: 30,
  }
}

describe('排程记录上限', () => {
  it('超过 2000 条时删除日期最早的记录并保持月初牌号链完整', () => {
    const data = createSeedData()
    const deviceId = data.devices[0].id
    const gradeId = data.grades[0].id
    data.schedules = {}

    const oldRows: ScheduleRow[] = []
    for (let i = 0; i < 500; i++) {
      const row = makeRow(i, gradeId)
      row.endTime = `2026-01-01T${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`
      oldRows.push(row)
    }
    oldRows[0].gradeId = data.grades[1]?.id ?? gradeId
    oldRows[1].gradeId = gradeId

    const newRows: ScheduleRow[] = []
    for (let i = 0; i < MAX_SCHEDULE_ROWS - 499; i++) {
      const row = makeRow(i, gradeId)
      const day = String(1 + Math.floor(i / 1440)).padStart(2, '0')
      const minutesOfDay = i % 1440
      row.endTime = `2026-02-${day}T${String(Math.floor(minutesOfDay / 60)).padStart(2, '0')}:${String(minutesOfDay % 60).padStart(2, '0')}`
      newRows.push(row)
    }

    data.schedules[`${deviceId}::2026-01`] = {
      rows: oldRows,
      updatedAt: '2026-01-01T00:00:00.000Z',
      monthStartMode: 'custom',
      monthStartGradeId: data.grades[1]?.id ?? gradeId,
    }
    data.schedules[`${deviceId}::2026-02`] = {
      rows: newRows,
      updatedAt: '2026-02-01T00:00:00.000Z',
      monthStartMode: 'custom',
      monthStartGradeId: gradeId,
    }

    const totalBefore = oldRows.length + newRows.length
    expect(totalBefore).toBe(MAX_SCHEDULE_ROWS + 1)

    const removed = enforceScheduleRowLimit(data)
    expect(removed).toBe(1)

    const jan = data.schedules[`${deviceId}::2026-01`]
    const feb = data.schedules[`${deviceId}::2026-02`]
    expect(jan.rows).toHaveLength(499)
    expect(feb.rows).toHaveLength(newRows.length)
    // 被删除的首行（月初时段）后，下一条生产牌号承接为月初牌号
    expect(jan.monthStartGradeId).toBe(gradeId)
    expect(jan.rows[0].gradeId).toBeNull()
    expect(jan.rows[0].plannedQty).toBeNull()
    const totalAfter = Object.values(data.schedules).reduce((sum, schedule) => sum + schedule.rows.length, 0)
    expect(totalAfter).toBe(MAX_SCHEDULE_ROWS)
  })

  it('未超过上限时不改动数据', () => {
    const data = createSeedData()
    const before = JSON.stringify(data.schedules)
    expect(enforceScheduleRowLimit(data)).toBe(0)
    expect(JSON.stringify(data.schedules)).toBe(before)
  })
})
