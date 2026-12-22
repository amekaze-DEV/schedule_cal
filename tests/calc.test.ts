import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { calculateSchedule } from '../src/core/calc'
import { formatDateTimeFull, formatLocalDateTime, getSettlementRange, toDateKey } from '../src/core/datetime'
import { applyHolidayYearPayload, getDayInfo, getMonthStats, getWorkdayResult } from '../src/core/holidays'
import { scheduleKey } from '../src/core/keys'
import { createSeedData, GRADE_IDS, SEED_DEVICE_ID, SEED_MONTH, SEED_YEAR } from '../src/core/seed'
import { normalizeAppData, parseImportPayload, createBackupFile, sanitizeForTransfer, syncRemoteFileName } from '../src/core/storage'
import { resolveInheritedMonthStartGradeId, resolveMonthEndGradeId } from '../src/core/schedule'
import { buildWorkbookBuffer } from '../src/core/xlsx'
import type { AppData, ScheduleRow, Settings } from '../src/core/types'
import type { HolidayDayItem } from '../src/core/holidays'

function buildHolidayDays(
  ranges: Array<[string, string, string]>,
  makeup: Array<[string, string]>,
): HolidayDayItem[] {
  const days: HolidayDayItem[] = []
  for (const [start, end, name] of ranges) {
    const cursor = new Date(`${start}T00:00:00`)
    const last = new Date(`${end}T00:00:00`)
    while (cursor.getTime() <= last.getTime()) {
      days.push({ name, date: toDateKey(cursor), isOffDay: true })
      cursor.setDate(cursor.getDate() + 1)
    }
  }
  for (const [date, name] of makeup) days.push({ name, date, isOffDay: false })
  return days
}

applyHolidayYearPayload({
  year: 2026,
  source: '测试数据',
  fetchedAt: '2026-11-20T00:00:00.000Z',
  days: buildHolidayDays(
    [
      ['2026-01-01', '2026-01-03', '元旦'],
      ['2026-02-15', '2026-02-23', '春节'],
      ['2026-04-04', '2026-04-06', '清明节'],
      ['2026-05-01', '2026-05-05', '劳动节'],
      ['2026-06-19', '2026-06-21', '端午节'],
      ['2026-09-25', '2026-09-27', '中秋节'],
      ['2026-10-01', '2026-10-07', '国庆节'],
    ],
    [
      ['2026-01-04', '元旦'],
      ['2026-02-14', '春节'],
      ['2026-02-28', '春节'],
      ['2026-05-09', '劳动节'],
      ['2026-09-20', '国庆节'],
      ['2026-10-10', '国庆节'],
    ],
  ),
})

applyHolidayYearPayload({
  year: 2027,
  source: '测试数据',
  fetchedAt: '2026-11-20T00:00:00.000Z',
  days: buildHolidayDays(
    [
      ['2027-01-01', '2027-01-03', '元旦'],
      ['2027-02-05', '2027-02-13', '春节'],
      ['2027-04-03', '2027-04-05', '清明节'],
      ['2027-05-01', '2027-05-05', '劳动节'],
      ['2027-06-09', '2027-06-09', '端午节'],
      ['2027-09-15', '2027-09-15', '中秋节'],
      ['2027-10-01', '2027-10-07', '国庆节'],
    ],
    [
      ['2027-01-31', '春节'],
      ['2027-02-14', '春节'],
      ['2027-05-08', '劳动节'],
      ['2027-09-26', '国庆节'],
      ['2027-10-09', '国庆节'],
    ],
  ),
})

function ctxOf(data: AppData) {
  const schedule = data.schedules[scheduleKey(SEED_DEVICE_ID, SEED_YEAR, SEED_MONTH)]
  return {
    year: SEED_YEAR,
    month: SEED_MONTH,
    monthStartMode: schedule?.monthStartMode ?? ('custom' as const),
    monthStartGradeId: schedule?.monthStartGradeId ?? null,
    settings: data.settings,
    grades: data.grades,
    transitions: data.transitions,
    negativeList: data.negativeList,
  }
}

function sampleRows(data: AppData): ScheduleRow[] {
  return data.schedules[scheduleKey(SEED_DEVICE_ID, SEED_YEAR, SEED_MONTH)].rows
}

describe('示例排程计算（生产时段结构）', () => {
  it('按生产时段计算切入/切出时间、理论时长与理论下次切换', () => {
    const data = createSeedData()
    const calc = calculateSchedule(sampleRows(data), ctxOf(data))
    const endTimes = calc.rows.map((row) =>
      row.isMonthEnd ? null : row.endDate ? formatLocalDateTime(row.endDate) : null,
    )
    expect(endTimes).toEqual([
      '2027-01-05T15:00',
      '2027-01-08T09:00',
      '2027-01-10T14:00',
      '2027-01-12T14:00',
      '2027-01-15T10:00',
      null,
    ])

    expect(calc.rows[0].isMonthStart).toBe(true)
    expect(calc.rows[0].gradeName).toBe('示例牌号A')
    expect(calc.rows[0].transitionQty).toBeNull()
    expect(calc.rows[0].durationHours).toBeNull()
    expect(calc.rows[0].nextSwitch).toBeNull()
    expect(calc.rows[0].complete).toBe(true)

    expect(calc.rows[1].gradeName).toBe('示例牌号B')
    expect(calc.rows[1].transitionQty).toBeCloseTo(315, 6)
    expect(calc.rows[1].transitionSource).toBe('auto-hours')
    expect(calc.rows[1].durationHours).toBeCloseTo(67.142857, 5)
    expect(formatDateTimeFull(calc.rows[1].nextSwitch)).toBe('2027-01-08 10:08')

    expect(calc.rows[2].transitionQty).toBe(70)
    expect(calc.rows[2].transitionSource).toBe('auto-qty')
    expect(calc.rows[2].durationHours).toBeCloseTo(53.015873, 5)
    expect(formatDateTimeFull(calc.rows[2].nextSwitch)).toBe('2027-01-10 14:00')

    expect(calc.rows[3].transitionQty).toBe(35)
    expect(calc.rows[3].load).toBe(30.5)
    expect(calc.rows[3].durationHours).toBeCloseTo(50.327869, 5)
    expect(formatDateTimeFull(calc.rows[3].nextSwitch)).toBe('2027-01-12 16:19')

    expect(calc.rows[4].transitionQty).toBe(100)
    expect(calc.rows[4].load).toBe(31.5)
    expect(calc.rows[4].durationHours).toBeCloseTo(66.666667, 5)
    expect(formatDateTimeFull(calc.rows[4].nextSwitch)).toBe('2027-01-15 08:40')

    expect(calc.rows[5].isMonthEnd).toBe(true)
    expect(calc.rows[5].gradeName).toBe('')
    expect(calc.rows[5].plannedQty).toBeNull()
    expect(calc.rows[5].durationHours).toBeNull()
    expect(calc.rows[5].nextSwitch).toBeNull()
    expect(calc.rows[5].complete).toBe(false)
    expect(calc.rows[5].status).toBe('incomplete')
  })

  it('识别非工作日并统计问题数量', () => {
    const data = createSeedData()
    const calc = calculateSchedule(sampleRows(data), ctxOf(data))
    expect(calc.rows[2].weekdayText).toBe('周日')
    expect(calc.rows[2].isWorkday).toBe(false)
    expect(calc.rows[2].isWorkHour).toBe(true)
    expect(calc.rows[2].issues.map((issue) => issue.type)).toContain('non_workday')
    expect(calc.rows[2].status).toBe('warning')
    expect(calc.rows[0].status).toBe('ok')
    expect(calc.rows[1].status).toBe('ok')
    expect(calc.rows[3].status).toBe('ok')
    expect(calc.problemCount).toBe(1)
    expect(calc.warningCount).toBe(1)
    expect(calc.errorCount).toBe(0)
    expect(calc.incompleteCount).toBe(1)
    expect(calc.totals.completeRows).toBe(5)
    expect(calc.totals.plannedTotal).toBe(6900)
    expect(calc.totals.transitionTotal).toBeCloseTo(520, 6)
    expect(calc.totals.durationHoursTotal).toBeCloseTo(237.153266, 4)
  })

  it('按生产时段核算实际产量（实际产量 = 时长 × 负荷，不扣减过渡料）', () => {
    const data = createSeedData()
    const calc = calculateSchedule(sampleRows(data), ctxOf(data))
    expect(calc.monthStart.name).toBe('示例牌号A')
    expect(calc.monthStart.load).toBe(31.5)
    expect(calc.monthStart.complete).toBe(true)
    expect(calc.actualRows).toHaveLength(6)
    const [r0, r1, r2, r3, r4, r5] = calc.actualRows

    expect(r0.isMonthStart).toBe(true)
    expect(r0.isMonthEnd).toBe(false)
    expect(r0.gradeName).toBe('示例牌号A')
    expect(r0.load).toBe(31.5)
    expect(r0.runtimeHours).toBeCloseTo(129, 6)
    expect(r0.actualQty).toBeCloseTo(4063.5, 6)
    expect(r0.transitionQty).toBeNull()
    expect(r0.plannedQty).toBeNull()
    expect(r0.variance).toBeNull()

    expect(r1.gradeName).toBe('示例牌号B')
    expect(r1.runtimeHours).toBeCloseTo(66, 6)
    expect(r1.actualQty).toBeCloseTo(2079, 6)
    expect(r1.transitionQty).toBeCloseTo(315, 6)
    expect(r1.plannedQty).toBe(1800)
    expect(r1.variance).toBeCloseTo(279, 6)

    expect(r2.gradeName).toBe('示例牌号C')
    expect(r2.actualQty).toBeCloseTo(1669.5, 6)
    expect(r2.variance).toBeCloseTo(69.5, 6)

    expect(r3.gradeName).toBe('示例牌号D')
    expect(r3.load).toBe(30.5)
    expect(r3.actualQty).toBeCloseTo(1464, 6)
    expect(r3.variance).toBeCloseTo(-36, 6)

    expect(r4.gradeName).toBe('示例牌号E')
    expect(r4.load).toBe(31.5)
    expect(r4.actualQty).toBeCloseTo(2142, 6)
    expect(r4.variance).toBeCloseTo(142, 6)

    expect(r5.isMonthEnd).toBe(true)
    expect(r5.gradeName).toBe('')
    expect(r5.load).toBe(31.5)
    expect(r5.runtimeHours).toBeCloseTo(380, 6)
    expect(r5.actualQty).toBeCloseTo(11970, 6)
    expect(r5.transitionQty).toBeNull()
    expect(r5.plannedQty).toBeNull()
    expect(r5.variance).toBeNull()

    expect(calc.totals.actualTotal).toBeCloseTo(23388, 6)
    expect(calc.totals.actualPlannedTotal).toBe(6900)
    expect(calc.totals.actualTransitionTotal).toBeCloseTo(520, 6)
    expect(calc.totals.varianceTotal).toBeCloseTo(16488, 6)
  })

  it('负荷默认取生产牌号默认负荷，也支持行内手填覆盖', () => {
    const data = createSeedData()
    const rows = sampleRows(data).map((row) => ({ ...row }))
    rows[5].gradeId = GRADE_IDS.gB
    rows[5].load = null
    const calc = calculateSchedule(rows, ctxOf(data))
    const closing = calc.actualRows.find((row) => row.isMonthEnd)
    expect(closing).toBeTruthy()
    expect(closing!.gradeName).toBe('示例牌号B')
    expect(closing!.load).toBe(31.5)
    expect(closing!.runtimeHours).toBeCloseTo(380, 6)
    expect(closing!.actualQty).toBeCloseTo(11970, 6)

    rows[5].load = 30.5
    const manual = calculateSchedule(rows, ctxOf(data))
    const manualClosing = manual.actualRows.find((row) => row.isMonthEnd)
    expect(manualClosing!.load).toBe(30.5)
    expect(manualClosing!.actualQty).toBeCloseTo(30.5 * 380, 6)
  })

  it('月初牌号沿用上月最后一个切入牌号，自定义时按所选牌号计算', () => {
    const data = createSeedData()
    const prevRows = sampleRows(data).map((row) => ({ ...row }))
    prevRows[5].gradeId = GRADE_IDS.gD
    data.schedules[scheduleKey(SEED_DEVICE_ID, 2026, 12)] = {
      rows: prevRows,
      updatedAt: '2026-12-31T00:00:00.000Z',
      monthStartMode: 'custom',
      monthStartGradeId: GRADE_IDS.gA,
    }
    expect(resolveMonthEndGradeId(data.schedules, SEED_DEVICE_ID, 2026, 12)).toBe(GRADE_IDS.gD)
    const inheritedStart = resolveInheritedMonthStartGradeId(data.schedules, SEED_DEVICE_ID, 2027, 1)
    expect(inheritedStart).toBe(GRADE_IDS.gD)

    const rows = sampleRows(data).map((row) => ({ ...row }))
    const calc = calculateSchedule(rows, {
      ...ctxOf(data),
      monthStartMode: 'inherit',
      inheritedGradeId: inheritedStart,
    })
    expect(calc.monthStart.name).toBe('示例牌号D')
    expect(calc.monthStart.load).toBe(30.5)
    expect(calc.rows[0].gradeName).toBe('示例牌号D')
    expect(calc.rows[0].load).toBe(30.5)
    const opening = calc.actualRows.find((row) => row.isMonthStart)
    expect(opening).toBeTruthy()
    expect(opening!.gradeName).toBe('示例牌号D')
    expect(opening!.load).toBe(30.5)
    expect(opening!.actualQty).toBeCloseTo(30.5 * 129, 6)

    const custom = calculateSchedule(rows, {
      ...ctxOf(data),
      monthStartMode: 'custom',
      monthStartGradeId: GRADE_IDS.gE,
    })
    expect(custom.monthStart.name).toBe('示例牌号E')
    expect(custom.monthStart.load).toBe(31.5)
    expect(custom.rows[0].gradeName).toBe('示例牌号E')
  })

  it('对照 Excel 示例（2026-12）核算排程与实际产量', () => {
    const data = createSeedData()
    const deviceId = SEED_DEVICE_ID
    const gradeIds = { a: 'g-a', b: 'g-b', c: 'g-c', d: 'g-d', e: 'g-e' }
    data.grades = [
      { id: gradeIds.a, name: 'A', deviceId, defaultLoad: 10, note: '' },
      { id: gradeIds.b, name: 'B', deviceId, defaultLoad: 20, note: '' },
      { id: gradeIds.c, name: 'C', deviceId, defaultLoad: 30, note: '' },
      { id: gradeIds.d, name: 'D', deviceId, defaultLoad: 40, note: '' },
      { id: gradeIds.e, name: 'E', deviceId, defaultLoad: 50, note: '' },
    ]
    data.transitions = [
      { id: 'tr-ab', fromGradeId: gradeIds.a, toGradeId: gradeIds.b, mode: 'qty', value: 50, note: '' },
      { id: 'tr-bc', fromGradeId: gradeIds.b, toGradeId: gradeIds.c, mode: 'qty', value: 100, note: '' },
      { id: 'tr-cd', fromGradeId: gradeIds.c, toGradeId: gradeIds.d, mode: 'qty', value: 150, note: '' },
      { id: 'tr-de', fromGradeId: gradeIds.d, toGradeId: gradeIds.e, mode: 'qty', value: 200, note: '' },
      { id: 'tr-ea', fromGradeId: gradeIds.e, toGradeId: gradeIds.a, mode: 'qty', value: 20, note: '' },
    ]
    data.negativeList = []
    const rows: ScheduleRow[] = [
      { id: 'x0', endTime: '2026-12-03T08:00', gradeId: null, plannedQty: null, transitionQty: null, transitionManual: false, load: null },
      { id: 'x1', endTime: '2026-12-07T14:00', gradeId: gradeIds.b, plannedQty: 2000, transitionQty: null, transitionManual: false, load: null },
      { id: 'x2', endTime: '2026-12-09T09:00', gradeId: gradeIds.c, plannedQty: 1000, transitionQty: null, transitionManual: false, load: null },
      { id: 'x3', endTime: '2026-12-11T15:00', gradeId: gradeIds.d, plannedQty: 2000, transitionQty: null, transitionManual: false, load: null },
      { id: 'x4', endTime: '2026-12-16T09:00', gradeId: gradeIds.e, plannedQty: 5000, transitionQty: null, transitionManual: false, load: null },
      { id: 'x5', endTime: null, gradeId: gradeIds.a, plannedQty: null, transitionQty: null, transitionManual: false, load: null },
    ]
    const calc = calculateSchedule(rows, {
      year: 2026,
      month: 12,
      monthStartMode: 'custom',
      monthStartGradeId: gradeIds.a,
      settings: data.settings,
      grades: data.grades,
      transitions: data.transitions,
      negativeList: data.negativeList,
    })

    expect(calc.monthStart.load).toBe(10)
    expect(calc.rows.map((row) => row.load)).toEqual([10, 20, 30, 40, 50, 10])
    expect(calc.rows.map((row) => row.transitionQty)).toEqual([null, 50, 100, 150, 200, 20])
    expect(calc.rows[0].durationHours).toBeNull()
    expect(calc.rows[1].durationHours).toBeCloseTo(102.5, 6)
    expect(formatDateTimeFull(calc.rows[1].nextSwitch)).toBe('2026-12-07 14:30')
    expect(calc.rows[2].durationHours).toBeCloseTo(1100 / 30, 6)
    expect(formatDateTimeFull(calc.rows[2].nextSwitch)).toBe('2026-12-09 02:40')
    expect(calc.rows[3].durationHours).toBeCloseTo(2150 / 40, 6)
    expect(formatDateTimeFull(calc.rows[3].nextSwitch)).toBe('2026-12-11 14:45')
    expect(calc.rows[4].durationHours).toBeCloseTo(104, 6)
    expect(formatDateTimeFull(calc.rows[4].nextSwitch)).toBe('2026-12-15 23:00')
    expect(calc.rows[5].isMonthEnd).toBe(true)
    expect(calc.rows[5].plannedQty).toBeNull()
    expect(calc.rows[5].durationHours).toBeNull()
    expect(calc.rows[5].nextSwitch).toBeNull()

    expect(calc.actualRows).toHaveLength(6)
    const [r0, r1, r2, r3, r4, r5] = calc.actualRows
    expect(r0.gradeName).toBe('A')
    expect(r0.runtimeHours).toBeCloseTo(74, 6)
    expect(r0.actualQty).toBeCloseTo(740, 6)
    expect(r0.plannedQty).toBeNull()
    expect(r1.gradeName).toBe('B')
    expect(r1.runtimeHours).toBeCloseTo(102, 6)
    expect(r1.actualQty).toBeCloseTo(2040, 6)
    expect(r1.transitionQty).toBe(50)
    expect(r1.plannedQty).toBe(2000)
    expect(r1.variance).toBeCloseTo(40, 6)
    expect(r2.actualQty).toBeCloseTo(1290, 6)
    expect(r2.transitionQty).toBe(100)
    expect(r2.plannedQty).toBe(1000)
    expect(r2.variance).toBeCloseTo(290, 6)
    expect(r3.actualQty).toBeCloseTo(2160, 6)
    expect(r3.transitionQty).toBe(150)
    expect(r3.plannedQty).toBe(2000)
    expect(r3.variance).toBeCloseTo(160, 6)
    expect(r4.actualQty).toBeCloseTo(5700, 6)
    expect(r4.transitionQty).toBe(200)
    expect(r4.plannedQty).toBe(5000)
    expect(r4.variance).toBeCloseTo(700, 6)
    expect(r5.gradeName).toBe('A')
    expect(r5.isMonthEnd).toBe(true)
    expect(r5.runtimeHours).toBeCloseTo(357, 6)
    expect(r5.actualQty).toBeCloseTo(3570, 6)
    expect(r5.transitionQty).toBe(20)
    expect(r5.plannedQty).toBeNull()
    expect(r5.variance).toBeNull()

    expect(calc.totals.actualTotal).toBeCloseTo(15500, 6)
    expect(calc.totals.actualTransitionTotal).toBeCloseTo(520, 6)
    expect(calc.totals.actualPlannedTotal).toBe(10000)
    expect(calc.totals.transitionTotal).toBeCloseTo(520, 6)
    expect(calc.totals.plannedTotal).toBe(10000)
  })

  it('月度结算区间为上月最后一天 06:00 至本月最后一天 06:00，并校验切出时间不超出区间', () => {
    const data = createSeedData()
    const range = getSettlementRange(2027, 1)
    expect(formatDateTimeFull(range.start)).toBe('2026-12-31 06:00')
    expect(formatDateTimeFull(range.end)).toBe('2027-01-31 06:00')
    const calc = calculateSchedule(sampleRows(data), ctxOf(data))
    expect(formatDateTimeFull(calc.settlementStart)).toBe('2026-12-31 06:00')
    expect(formatDateTimeFull(calc.settlementEnd)).toBe('2027-01-31 06:00')

    const rows = sampleRows(data).map((row) => ({ ...row }))
    rows[0].endTime = '2026-12-31T05:59'
    const early = calculateSchedule(rows, ctxOf(data))
    expect(early.rows[0].issues.some((issue) => issue.type === 'out_of_range')).toBe(true)
    expect(early.rows[0].status).toBe('error')

    rows[0].endTime = '2027-01-31T06:01'
    const late = calculateSchedule(rows, ctxOf(data))
    expect(late.rows[0].issues.some((issue) => issue.type === 'out_of_range')).toBe(true)

    rows[0].endTime = '2026-12-31T06:01'
    const valid = calculateSchedule(rows, ctxOf(data))
    expect(valid.rows[0].issues.some((issue) => issue.type === 'out_of_range')).toBe(false)
  })

  it('最后一行切出时间留空按月末计算，填写后按填写时间计算', () => {
    const data = createSeedData()
    const blankRows = sampleRows(data).map((row) => ({ ...row }))
    blankRows[5].endTime = null
    const blankCalc = calculateSchedule(blankRows, ctxOf(data))
    expect(blankCalc.rows[5].isMonthEnd).toBe(true)
    expect(formatDateTimeFull(blankCalc.rows[5].endDate)).toBe('2027-01-31 06:00')
    const blankClosing = blankCalc.actualRows.find((row) => row.isMonthEnd)
    expect(blankClosing).toBeTruthy()
    expect(blankClosing!.endAutoMonth).toBe(true)
    expect(formatDateTimeFull(blankClosing!.end)).toBe('2027-01-31 06:00')
    expect(blankClosing!.runtimeHours).toBeCloseTo(380, 6)

    const filledRows = sampleRows(data).map((row) => ({ ...row }))
    filledRows[5].endTime = '2027-01-20T00:00'
    const filledCalc = calculateSchedule(filledRows, ctxOf(data))
    expect(filledCalc.rows[5].endTime).toBe('2027-01-20T00:00')
    expect(formatDateTimeFull(filledCalc.rows[5].endDate)).toBe('2027-01-20 00:00')
    const filledClosing = filledCalc.actualRows.find((row) => row.isMonthEnd)
    expect(filledClosing).toBeTruthy()
    expect(filledClosing!.endAutoMonth).toBe(false)
    expect(filledClosing!.runtimeHours).toBeCloseTo(110, 6)
    expect(filledClosing!.actualQty).toBeCloseTo(31.5 * 110, 6)
  })

  it('每一行计划产量均为选填：未填不计算理论时长与下次切换且不报错，填写后按公式计算', () => {
    const data = createSeedData()
    const rows = sampleRows(data).map((row) => ({ ...row }))
    rows[0].plannedQty = null
    rows[5].gradeId = GRADE_IDS.gB
    rows[5].transitionManual = true
    rows[5].transitionQty = 20
    rows[5].plannedQty = null
    const blankCalc = calculateSchedule(rows, ctxOf(data))
    expect(blankCalc.rows[0].plannedQty).toBeNull()
    expect(blankCalc.rows[0].durationHours).toBeNull()
    expect(blankCalc.rows[0].nextSwitch).toBeNull()
    expect(blankCalc.rows[0].complete).toBe(true)
    expect(blankCalc.rows[0].missingFields).not.toContain('计划产量')
    expect(blankCalc.rows[5].plannedQty).toBeNull()
    expect(blankCalc.rows[5].durationHours).toBeNull()
    expect(blankCalc.rows[5].nextSwitch).toBeNull()
    expect(blankCalc.rows[5].complete).toBe(true)
    expect(blankCalc.rows[5].missingFields).not.toContain('计划产量')
    expect(blankCalc.incompleteCount).toBe(0)

    rows[0].plannedQty = 1000
    rows[5].plannedQty = 5000
    const filledCalc = calculateSchedule(rows, ctxOf(data))
    expect(filledCalc.rows[0].durationHours).toBeCloseTo(1000 / 31.5, 6)
    expect(filledCalc.rows[0].nextSwitch).not.toBeNull()
    expect(filledCalc.rows[5].durationHours).toBeCloseTo((5000 + 20) / 31.5, 6)
    expect(filledCalc.rows[5].nextSwitch).not.toBeNull()
    const closing = filledCalc.actualRows.find((row) => row.isMonthEnd)
    expect(closing!.plannedQty).toBe(5000)
    expect(closing!.variance).toBeCloseTo(31.5 * 380 - 5000, 6)
  })

  it('支持多个工作时段（午休等间隔）', () => {
    const data = createSeedData()
    const settings: Settings = {
      ...data.settings,
      workPeriods: [
        { start: '08:00', end: '12:00' },
        { start: '13:00', end: '17:00' },
      ],
    }
    const rows = sampleRows(data).map((row) => ({ ...row }))
    rows[0].endTime = '2027-01-05T12:30'
    const calc = calculateSchedule(rows, { ...ctxOf(data), settings })
    expect(calc.rows[0].isWorkHour).toBe(false)
    expect(calc.rows[0].issues.some((issue) => issue.type === 'non_workhours')).toBe(true)
    expect(calc.rows[0].issues.find((issue) => issue.type === 'non_workhours')?.severity).toBe('error')
    expect(calc.rows[0].issues.find((issue) => issue.type === 'non_workhours')?.message).toContain('08:00–12:00、13:00–17:00')

    rows[0].endTime = '2027-01-05T13:00'
    const calc2 = calculateSchedule(rows, { ...ctxOf(data), settings })
    expect(calc2.rows[0].isWorkHour).toBe(true)
    expect(calc2.rows[0].issues.some((issue) => issue.type === 'non_workhours')).toBe(false)
  })
})

describe('规则检查', () => {
  it('命中负面清单时标记冲突', () => {
    const data = createSeedData()
    const rows: ScheduleRow[] = [
      { id: 'r0', endTime: '2027-01-05T15:00', gradeId: null, plannedQty: null, transitionQty: null, transitionManual: false, load: null },
      { id: 'r1', endTime: null, gradeId: GRADE_IDS.gC, plannedQty: null, transitionQty: 50, transitionManual: true, load: 31.5 },
    ]
    const calc = calculateSchedule(rows, {
      ...ctxOf(data),
      monthStartGradeId: GRADE_IDS.gE,
    })
    expect(calc.rows[1].issues.some((issue) => issue.type === 'negative')).toBe(true)
    expect(calc.rows[1].status).toBe('error')
    expect(calc.errorCount).toBe(1)
  })

  it('识别非工作时段与同牌号切换', () => {
    const data = createSeedData()
    const rows: ScheduleRow[] = [
      { id: 'r0', endTime: '2027-01-05T20:00', gradeId: null, plannedQty: null, transitionQty: null, transitionManual: false, load: null },
      { id: 'r1', endTime: null, gradeId: GRADE_IDS.gA, plannedQty: null, transitionQty: null, transitionManual: false, load: 31.5 },
    ]
    const calc = calculateSchedule(rows, ctxOf(data))
    expect(calc.rows[0].isWorkHour).toBe(false)
    expect(calc.rows[0].issues.some((issue) => issue.type === 'non_workhours')).toBe(true)
    const sameGrade = calc.rows[1].issues.find((issue) => issue.type === 'same_grade')
    expect(sameGrade).toBeTruthy()
    expect(sameGrade!.severity).toBe('error')
    expect(sameGrade!.message).toContain('不能与上一时段相同')
    expect(calc.rows[1].status).toBe('error')
  })

  it('识别切出时间早于切入时间并停止计算该时段实际产量', () => {
    const data = createSeedData()
    const rows: ScheduleRow[] = [
      { id: 'r0', endTime: '2027-01-05T15:00', gradeId: null, plannedQty: null, transitionQty: null, transitionManual: false, load: null },
      { id: 'r1', endTime: '2027-01-05T09:00', gradeId: GRADE_IDS.gB, plannedQty: 1800, transitionQty: null, transitionManual: false, load: null },
      { id: 'r2', endTime: null, gradeId: GRADE_IDS.gC, plannedQty: null, transitionQty: null, transitionManual: false, load: null },
    ]
    const calc = calculateSchedule(rows, ctxOf(data))
    const reversed = calc.rows[1].issues.find((issue) => issue.type === 'time_reversed')
    expect(reversed).toBeTruthy()
    expect(reversed!.message).toContain('切出时间')
    expect(reversed!.message).toContain('不能早于或等于切入时间')
    expect(calc.actualRows.some((row) => row.rowIndex === 1)).toBe(false)
    expect(calc.errorCount).toBe(1)
  })
})

describe('法定节假日与工作日判定', () => {
  it('按 2027 年国务院安排判定元旦与周末', () => {
    const data = createSeedData()
    const settings = data.settings
    expect(getWorkdayResult(new Date(2027, 0, 1), settings)).toMatchObject({ isWorkday: false, kind: 'holiday', label: '元旦' })
    expect(getWorkdayResult(new Date(2027, 0, 4), settings)).toMatchObject({ isWorkday: true, kind: 'workday' })
    expect(getWorkdayResult(new Date(2027, 0, 10), settings)).toMatchObject({ isWorkday: false, kind: 'weekend' })
    expect(getWorkdayResult(new Date(2027, 1, 5), settings)).toMatchObject({ isWorkday: false, kind: 'holiday', label: '春节' })
    expect(getWorkdayResult(new Date(2027, 0, 31), settings)).toMatchObject({ isWorkday: true, kind: 'makeup' })
  })

  it('按 2026 年国务院安排判定国庆与调休上班', () => {
    const settings = createSeedData().settings
    expect(getWorkdayResult(new Date(2026, 9, 1), settings)).toMatchObject({ isWorkday: false, kind: 'holiday', label: '国庆节' })
    expect(getWorkdayResult(new Date(2026, 9, 10), settings)).toMatchObject({ isWorkday: true, kind: 'makeup' })
    expect(getWorkdayResult(new Date(2026, 9, 12), settings)).toMatchObject({ isWorkday: true, kind: 'workday' })
  })

  it('未收录年份回退到每周工作日规则并标记 yearCovered=false', () => {
    const settings = createSeedData().settings
    const result = getWorkdayResult(new Date(2028, 0, 3), settings)
    expect(result.isWorkday).toBe(true)
    expect(result.yearCovered).toBe(false)
    const info = getDayInfo(new Date(2027, 0, 5), settings)
    expect(info.lunarLabel).toBe('小寒')
    expect(toDateKey(info.date)).toBe('2027-01-05')
  })

  it('生成 2027 年 1 月工作日统计', () => {
    const settings = createSeedData().settings
    const stats = getMonthStats(2027, 1, settings)
    expect(stats.totalDays).toBe(31)
    expect(stats.holidays).toBe(3)
    expect(stats.makeupWorkdays).toBe(1)
    expect(stats.workdays).toBe(21)
    expect(stats.restDays).toBe(10)
    expect(stats.yearCovered).toBe(true)
  })
})

describe('数据导入导出与同步数据', () => {
  it('备份文件移除同步凭据且可还原', () => {
    const data = createSeedData()
    data.sync.account = 'demo'
    data.sync.syncCode = '1234'
    data.sync.webdav.password = 'secret'
    const backup = createBackupFile(data, '2026-12-21T00:00:00.000Z')
    expect(backup.data.sync.syncCode).toBe('')
    expect(backup.data.sync.webdav.password).toBe('')
    expect(sanitizeForTransfer(data).sync.webdav.password).toBe('')
    const parsed = parseImportPayload(JSON.stringify(backup))
    expect(parsed.source).toBe('backup')
    expect(parsed.data.devices).toHaveLength(2)
    expect(parsed.data.grades).toHaveLength(5)
    expect(parsed.data.schedules[scheduleKey(SEED_DEVICE_ID, SEED_YEAR, SEED_MONTH)].rows).toHaveLength(6)
  })

  it('拒绝格式不正确的导入文件', () => {
    expect(() => parseImportPayload('not json')).toThrow(/JSON/)
    expect(() => parseImportPayload(JSON.stringify({ hello: 'world' }))).toThrow(/未识别/)
    expect(() => parseImportPayload(JSON.stringify({ format: 'schedulecalc-backup', data: { devices: [], grades: [] } }))).toThrow(/至少需要一个有效装置/)
  })

  it('旧版切换行数据迁移为生产时段结构并固化自动衔接时间', () => {
    const old = JSON.parse(JSON.stringify(createSeedData())) as any
    old.settings = { workStart: '08:00', workEnd: '17:00', workDays: [1, 2, 3, 4, 5], autoFillRounding: 'hour', theme: 'light' }
    old.devices.forEach((d: any) => { d.defaultLoad = 30 })
    old.grades.forEach((g: any) => { delete g.deviceId })
    const key = scheduleKey(SEED_DEVICE_ID, SEED_YEAR, SEED_MONTH)
    const oldRows = [
      { id: 'o1', switchTime: '2027-01-05T15:00', timeManual: true, outGradeId: GRADE_IDS.gA, inGradeId: GRADE_IDS.gB, plannedQty: 1800, transitionQty: null, transitionManual: false, load: 31.5 },
      { id: 'o2', switchTime: '2027-01-08T09:00', timeManual: true, outGradeId: null, inGradeId: GRADE_IDS.gC, plannedQty: 1600, transitionQty: null, transitionManual: false, load: 31.5 },
      { id: 'o3', switchTime: null, timeManual: false, outGradeId: null, inGradeId: GRADE_IDS.gD, plannedQty: 1500, transitionQty: null, transitionManual: false, load: 31.5 },
      { id: 'o4', switchTime: null, timeManual: false, outGradeId: null, inGradeId: GRADE_IDS.gE, plannedQty: 2000, transitionQty: null, transitionManual: false, load: 30.5 },
      { id: 'o5', switchTime: null, timeManual: false, outGradeId: null, inGradeId: null, plannedQty: null, transitionQty: null, transitionManual: false, load: 31.5 },
    ]
    old.schedules[key] = { rows: oldRows, updatedAt: '2027-01-01T00:00:00.000Z', monthStartMode: 'custom' }
    const migrated = normalizeAppData(old)
    expect(migrated.settings.workPeriods).toEqual([{ start: '08:00', end: '17:00' }])
    expect(migrated.devices.every((d) => !('defaultLoad' in d))).toBe(true)
    expect(migrated.grades.every((g) => g.deviceId === SEED_DEVICE_ID)).toBe(true)
    const schedule = migrated.schedules[key]
    expect(schedule.monthStartMode).toBe('custom')
    expect(schedule.monthStartGradeId).toBe(GRADE_IDS.gA)
    expect(schedule.rows.map((r) => r.endTime)).toEqual([
      '2027-01-05T15:00',
      '2027-01-08T09:00',
      '2027-01-10T14:00',
      '2027-01-12T16:00',
      '2027-01-15T10:00',
      null,
    ])
    expect(schedule.rows.map((r) => r.gradeId)).toEqual([
      null,
      GRADE_IDS.gB,
      GRADE_IDS.gC,
      GRADE_IDS.gD,
      GRADE_IDS.gE,
      null,
    ])
    expect(schedule.rows.map((r) => r.plannedQty)).toEqual([null, 1800, 1600, 1500, 2000, null])
    expect(schedule.rows.map((r) => r.load)).toEqual([31.5, 31.5, 31.5, 30.5, 31.5, 31.5])
  })

  it('生成安全的远程文件名', () => {
    expect(syncRemoteFileName('张三 / 调度')).toBe('ScheduleCalc_张三_调度.json')
    expect(syncRemoteFileName('')).toBe('ScheduleCalc_default.json')
  })
})

describe('XLSX 导出', () => {
  it('导出内容为实际产量核算表', async () => {
    const data = createSeedData()
    const bytes = await buildWorkbookBuffer(data, SEED_DEVICE_ID, SEED_YEAR, SEED_MONTH)
    expect(bytes.byteLength).toBeGreaterThan(3000)

    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(bytes as unknown as ArrayBuffer)
    expect(wb.worksheets.map((ws) => ws.name)).toEqual(['实际产量核算'])

    const actualSheet = wb.getWorksheet('实际产量核算')!
    expect(String(actualSheet.getCell('A1').value)).toContain('实际产量核算')
    expect([
      actualSheet.getCell('A4').value,
      actualSheet.getCell('B4').value,
      actualSheet.getCell('C4').value,
      actualSheet.getCell('D4').value,
      actualSheet.getCell('E4').value,
      actualSheet.getCell('F4').value,
      actualSheet.getCell('G4').value,
      actualSheet.getCell('H4').value,
    ]).toEqual(['切入时间', '切出时间', '生产牌号', '实际生产时长', '实际产量', '预计过渡料', '计划产量', '差异'])
    // 第 5 行：月初时段
    expect(actualSheet.getCell('A5').value).toBe('月初')
    expect(actualSheet.getCell('C5').value).toBe('示例牌号A')
    expect(actualSheet.getCell('D5').value).toBeCloseTo(129, 6)
    expect(actualSheet.getCell('E5').value).toMatchObject({ result: 4063.5 })
    expect(actualSheet.getCell('F5').value).toBe('')
    // 第 6 行：第一个普通生产时段
    expect(actualSheet.getCell('C6').value).toBe('示例牌号B')
    expect(actualSheet.getCell('D6').value).toBeCloseTo(66, 6)
    expect(actualSheet.getCell('E6').value).toMatchObject({ formula: expect.stringContaining('D6*31.5'), result: 2079 })
    expect(actualSheet.getCell('F6').value).toBeCloseTo(315, 6)
    expect(actualSheet.getCell('G6').value).toBe(1800)
    expect(actualSheet.getCell('H6').value).toMatchObject({ result: 279 })
    // 第 10 行：月末时段；第 11 行：总产量/总过渡料
    expect(actualSheet.getCell('B10').value).toBe('月末')
    expect(actualSheet.getCell('D10').value).toBeCloseTo(380, 6)
    expect(actualSheet.getCell('E10').value).toMatchObject({ result: 11970 })
    expect(String(actualSheet.getCell('A11').value)).toBe('总产量')
    expect(actualSheet.getCell('C11').value).toMatchObject({ result: 23388 })
    expect(String(actualSheet.getCell('D11').value)).toBe('总过渡料')
    expect(actualSheet.getCell('F11').value).toMatchObject({ result: 520 })
  })
})
