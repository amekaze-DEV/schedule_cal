import { describe, expect, it } from 'vitest'
import {
  applyHolidayYearPayload,
  getCoveredHolidayYears,
  getHolidayYearMeta,
  getWorkdayResult,
  pruneHolidayYears,
} from '../src/core/holidays'
import { getHolidayWindowYears, parseChineseDays, parseHolidayCn, parseTimor } from '../src/services/holiday-sync'

const SETTINGS = { workDays: [1, 2, 3, 4, 5] }

const HOLIDAY_CN_2029 = {
  year: 2029,
  papers: ['https://example.com/notice'],
  days: [
    { name: '元旦', date: '2029-01-01', isOffDay: true },
    { name: '元旦', date: '2029-01-02', isOffDay: true },
    { name: '元旦', date: '2029-01-03', isOffDay: true },
    { name: '春节', date: '2029-02-12', isOffDay: true },
    { name: '春节', date: '2029-02-13', isOffDay: true },
    { name: '春节', date: '2029-02-14', isOffDay: true },
    { name: '春节', date: '2029-02-15', isOffDay: true },
    { name: '春节', date: '2029-02-24', isOffDay: false },
    { name: '清明节', date: '2029-04-04', isOffDay: true },
    { name: '清明节', date: '2029-04-05', isOffDay: true },
    { name: '清明节', date: '2029-04-06', isOffDay: true },
    { name: '劳动节', date: '2029-05-01', isOffDay: true },
    { name: '劳动节', date: '2029-05-02', isOffDay: true },
  ],
}

const TIMOR_2030 = {
  code: 0,
  holiday: {
    '01-01': { holiday: true, name: '元旦', date: '2030-01-01' },
    '01-02': { holiday: true, name: '元旦', date: '2030-01-02' },
    '01-03': { holiday: true, name: '元旦', date: '2030-01-03' },
    '02-02': { holiday: true, name: '除夕', date: '2030-02-02' },
    '02-03': { holiday: true, name: '初一', date: '2030-02-03' },
    '02-04': { holiday: true, name: '初二', date: '2030-02-04' },
    '02-05': { holiday: true, name: '初三', date: '2030-02-05' },
    '02-09': { holiday: false, name: '春节后补班', target: '春节', date: '2030-02-09' },
    '04-05': { holiday: true, name: '清明节', date: '2030-04-05' },
    '05-01': { holiday: true, name: '劳动节', date: '2030-05-01' },
    '05-02': { holiday: true, name: '劳动节', date: '2030-05-02' },
    '05-03': { holiday: true, name: '劳动节', date: '2030-05-03' },
    '06-05': { holiday: true, name: '端午节', date: '2030-06-05' },
    '09-12': { holiday: true, name: '中秋节', date: '2030-09-12' },
  },
}

const CHINESE_DAYS_2031 = {
  holidays: {
    '2031-01-01': "New Year's Day,元旦,1",
    '2031-01-02': "New Year's Day,元旦,1",
    '2031-01-03': "New Year's Day,元旦,1",
    '2031-01-22': 'Spring Festival,春节,4',
    '2031-01-23': 'Spring Festival,春节,4',
    '2031-01-24': 'Spring Festival,春节,4',
    '2031-01-25': 'Spring Festival,春节,4',
    '2031-04-05': 'Tomb-sweeping Day,清明节,1',
    '2031-05-01': 'Labour Day,劳动节,2',
    '2031-05-02': 'Labour Day,劳动节,2',
    '2031-06-24': 'Dragon Boat Festival,端午节,1',
    '2031-10-01': 'National Day,国庆节,3',
  },
  workdays: {
    '2031-02-01': 'Spring Festival,春节,4',
    '2031-04-26': 'Labour Day,劳动节,2',
  },
}

describe('源解析', () => {
  it('holiday-cn 结构校验通过', () => {
    const days = parseHolidayCn(HOLIDAY_CN_2029, 2029)
    expect(days).toHaveLength(HOLIDAY_CN_2029.days.length)
  })

  it('holiday-cn 拒绝年份不符与日期越界', () => {
    expect(parseHolidayCn(HOLIDAY_CN_2029, 2030)).toBeNull()
    expect(parseHolidayCn({ year: 2029, days: [{ name: '元旦', date: '2028-01-01', isOffDay: true }] }, 2029)).toBeNull()
    expect(parseHolidayCn('not-json', 2029)).toBeNull()
  })

  it('timor 源把补班日映射为调休，春节各天归并为春节', () => {
    const days = parseTimor(TIMOR_2030, 2030)
    expect(days).not.toBeNull()
    const makeup = days?.find((day) => day.date === '2030-02-09')
    expect(makeup).toEqual({ name: '春节', date: '2030-02-09', isOffDay: false })
    expect(days?.find((day) => day.date === '2030-02-03')?.name).toBe('春节')
  })

  it('timor 对未发布年份返回空对象时视为无数据', () => {
    expect(parseTimor({ code: 0, holiday: {} }, 2032)).toBeNull()
  })

  it('chinese-days 源解析放假与补班', () => {
    const days = parseChineseDays(CHINESE_DAYS_2031, 2031)
    expect(days?.find((day) => day.date === '2031-01-22')?.name).toBe('春节')
    expect(days?.find((day) => day.date === '2031-02-01')).toEqual({ name: '春节', date: '2031-02-01', isOffDay: false })
    expect(parseChineseDays({ holidays: {} }, 2031)).toBeNull()
  })
})

describe('同步数据写入后的工作日判定', () => {
  it('三个源的数据都能正确覆盖内置规则', () => {
    applyHolidayYearPayload({ year: 2029, days: parseHolidayCn(HOLIDAY_CN_2029, 2029)!, source: 'holiday-cn', fetchedAt: '2026-11-20T00:00:00.000Z' })
    applyHolidayYearPayload({ year: 2030, days: parseTimor(TIMOR_2030, 2030)!, source: 'timor.tech', fetchedAt: '2026-11-20T00:00:00.000Z' })
    applyHolidayYearPayload({ year: 2031, days: parseChineseDays(CHINESE_DAYS_2031, 2031)!, source: 'chinese-days', fetchedAt: '2026-11-20T00:00:00.000Z' })

    expect(getCoveredHolidayYears()).toEqual(expect.arrayContaining([2029, 2030, 2031]))
    expect(getHolidayYearMeta(2030).source).toContain('timor')

    expect(getWorkdayResult(new Date(2029, 1, 24), SETTINGS).kind).toBe('makeup')
    expect(getWorkdayResult(new Date(2030, 1, 9), SETTINGS).label).toBe('春节调休')
    expect(getWorkdayResult(new Date(2031, 1, 1), SETTINGS).label).toBe('春节调休')
    expect(getWorkdayResult(new Date(2031, 9, 1), SETTINGS).holidayName).toBe('国庆节')
  })
})

describe('未同步年份的推算兜底', () => {
  it('按农历推出法定节假日骨架但不臆造调休', () => {
    const meta = getHolidayYearMeta(2035)
    expect(meta.origin).toBe('estimated')
    expect(meta.covered).toBe(false)
    expect(meta.source).toContain('推算')

    expect(getWorkdayResult(new Date(2035, 0, 1), SETTINGS).kind).toBe('holiday')
    expect(getWorkdayResult(new Date(2035, 9, 2), SETTINGS).holidayName).toBe('国庆节')
  })

  it('推算年份的周末仍按每周工作日规则判断', () => {
    const result = getWorkdayResult(new Date(2035, 5, 9), SETTINGS)
    expect(result.isWorkday).toBe(false)
    expect(result.kind).toBe('weekend')
    expect(result.yearCovered).toBe(false)
  })
})

describe('超期年份清理', () => {
  it('窗口随系统时间滚动，不写死年份', () => {
    expect(getHolidayWindowYears(new Date(2030, 5, 1))).toEqual([2029, 2030, 2031])
    expect(getHolidayWindowYears(new Date(2026, 11, 22))).toEqual([2025, 2026, 2027])
  })

  it('只保留窗口内年份，超期数据回到推算状态', () => {
    applyHolidayYearPayload({
      year: 2040,
      days: [
        { name: '元旦', date: '2040-01-01', isOffDay: true },
        { name: '春节', date: '2040-02-12', isOffDay: true },
      ],
      source: '测试数据',
      fetchedAt: '2040-11-20T00:00:00.000Z',
    })
    expect(getCoveredHolidayYears()).toContain(2040)

    pruneHolidayYears([2031])
    expect(getCoveredHolidayYears()).toEqual([2031])
    expect(getHolidayYearMeta(2040).origin).toBe('estimated')
    expect(getHolidayYearMeta(2040).covered).toBe(false)
  })
})
