import { reactive } from 'vue'
import { addDays, buildMonthGrid, daysInMonth, getWeekday, parseDateKey, toDateKey, toMonthKey, weekdayName } from './datetime'
import { getLunarInfo, lunarToSolarKey, solarTermKey } from './lunar'
import type { CalendarCell, DayInfo, DayKind, MonthStats, Settings } from './types'

/** auto=启动时从公开数据源自动同步；estimated=未获取到数据时按农历推算的兜底 */
export type HolidayOrigin = 'auto' | 'estimated'

interface HolidayYearRecord {
  holidays: Record<string, string>
  workdays: Record<string, string>
  source: string
  origin: HolidayOrigin
  updatedAt: string | null
}

export interface HolidayDayItem {
  name: string
  date: string
  isOffDay: boolean
}

export interface HolidayYearPayload {
  year: number
  days: HolidayDayItem[]
  /** 数据来源标识，如 holiday-cn / timor.tech / chinese-days */
  source: string
  fetchedAt?: string
}

/** 启动时写入的自动同步数据；reactive 保证日历与排产结果随同步自动刷新 */
const AUTO_YEARS = reactive<Record<number, HolidayYearRecord>>({})
const estimatedYears = new Map<number, HolidayYearRecord>()

/** 将数据源解析出的年度数据写入内存 */
export function applyHolidayYearPayload(payload: HolidayYearPayload): void {
  const holidays: Record<string, string> = {}
  const workdays: Record<string, string> = {}
  for (const day of payload.days) {
    if (day.isOffDay) holidays[day.date] = day.name
    else workdays[day.date] = `${day.name}调休`
  }
  AUTO_YEARS[payload.year] = {
    holidays,
    workdays,
    source: payload.source,
    origin: 'auto',
    updatedAt: payload.fetchedAt ?? null,
  }
}

/** 已同步成功的年份，用于日历页展示 */
export function getCoveredHolidayYears(): number[] {
  return Object.keys(AUTO_YEARS)
    .map(Number)
    .sort((a, b) => a - b)
}

/** 仅保留指定年份的数据，超期年份（上一年之前、下一年之后）立即清理 */
export function pruneHolidayYears(keepYears: number[]): void {
  const keep = new Set(keepYears)
  for (const key of Object.keys(AUTO_YEARS)) {
    const year = Number(key)
    if (!keep.has(year)) delete AUTO_YEARS[year]
  }
  for (const year of Array.from(estimatedYears.keys())) {
    if (!keep.has(year)) estimatedYears.delete(year)
  }
}

const STATUTORY_RANGE: Array<{ label: string; days: number; anchor: (year: number) => string | null }> = [
  { label: '元旦', days: 1, anchor: (year) => `${year}-01-01` },
  { label: '春节', days: 4, anchor: (year) => lunarToSolarKey(year, 1, 1) },
  { label: '清明节', days: 1, anchor: (year) => solarTermKey(year, '清明', 4) },
  { label: '劳动节', days: 2, anchor: (year) => `${year}-05-01` },
  { label: '端午节', days: 1, anchor: (year) => lunarToSolarKey(year, 5, 5) },
  { label: '中秋节', days: 1, anchor: (year) => lunarToSolarKey(year, 8, 15) },
  { label: '国庆节', days: 3, anchor: (year) => `${year}-10-01` },
]

/**
 * 未同步到官方安排时的兜底：按农历与《全国年节及纪念日放假办法》推出法定节假日骨架。
 * 调休上班日由国务院办公厅逐年单独通知，无法推算，因此一律不生成。
 */
function estimateYear(year: number): HolidayYearRecord | null {
  if (year < 1901 || year > 2100) return null
  const cached = estimatedYears.get(year)
  if (cached) return cached
  const holidays: Record<string, string> = {}
  const put = (key: string | null, label: string): void => {
    if (!key || !key.startsWith(`${year}-`)) return
    const existing = holidays[key]
    holidays[key] = existing && !existing.includes(label) ? `${existing}、${label}` : label
  }
  for (const item of STATUTORY_RANGE) {
    const anchor = item.anchor(year)
    if (!anchor) continue
    // 春节以正月初一为锚点，向前推一天纳入除夕
    let cursor = parseDateKey(anchor)
    if (item.label === '春节') cursor = addDays(cursor, -1)
    for (let i = 0; i < item.days; i++) {
      put(toDateKey(cursor), item.label)
      cursor = addDays(cursor, 1)
    }
  }
  const record: HolidayYearRecord = {
    holidays,
    workdays: {},
    source: `未获取到 ${year} 年节假日安排，按农历推算法定节假日（不含调休）`,
    origin: 'estimated',
    updatedAt: null,
  }
  estimatedYears.set(year, record)
  return record
}

function resolveYearRecord(year: number): HolidayYearRecord | null {
  return AUTO_YEARS[year] ?? estimateYear(year)
}

const lunarCache = new Map<string, ReturnType<typeof getLunarInfo>>()

function getLunarCached(date: Date) {
  const key = toDateKey(date)
  let cached = lunarCache.get(key)
  if (!cached) {
    cached = getLunarInfo(date)
    lunarCache.set(key, cached)
  }
  return cached
}

export interface HolidayYearMeta {
  /** 是否已同步到官方数据；推算的兜底数据不算收录 */
  covered: boolean
  origin: HolidayOrigin | 'none'
  source: string
  updatedAt: string | null
}

export function getHolidayYearMeta(year: number): HolidayYearMeta {
  const record = resolveYearRecord(year)
  if (!record) {
    return {
      covered: false,
      origin: 'none',
      source: `未获取到 ${year} 年节假日安排，按设置的工作日规则判断`,
      updatedAt: null,
    }
  }
  return {
    covered: record.origin === 'auto',
    origin: record.origin,
    source: record.source,
    updatedAt: record.updatedAt,
  }
}

export interface WorkdayResult {
  isWorkday: boolean
  kind: DayKind
  label: string | null
  holidayName: string | null
  yearCovered: boolean
}

/**
 * 判定某一天是否为工作日：
 * 1. 法定节假日 -> 休息日；
 * 2. 调休上班日 -> 工作日（优先于周末规则）；
 * 3. 其余按设置中的每周工作日规则判断。
 */
export function getWorkdayResult(date: Date, settings: Pick<Settings, 'workDays'>): WorkdayResult {
  const key = toDateKey(date)
  const year = date.getFullYear()
  const record = resolveYearRecord(year)
  const weekday = getWeekday(date)
  if (record && record.origin === 'auto') {
    const holiday = record.holidays[key]
    if (holiday) {
      return { isWorkday: false, kind: 'holiday', label: holiday, holidayName: holiday, yearCovered: true }
    }
    const makeup = record.workdays[key]
    if (makeup) {
      return { isWorkday: true, kind: 'makeup', label: makeup, holidayName: null, yearCovered: true }
    }
    if (settings.workDays.includes(weekday)) {
      return { isWorkday: true, kind: 'workday', label: null, holidayName: null, yearCovered: true }
    }
    return {
      isWorkday: false,
      kind: 'weekend',
      label: weekday >= 6 ? '周末休息日' : '非工作日',
      holidayName: null,
      yearCovered: true,
    }
  }
  // 推算年份：只认法定节假日骨架，其余按每周工作日规则
  const estimatedHoliday = record?.holidays[key]
  if (estimatedHoliday) {
    return { isWorkday: false, kind: 'holiday', label: estimatedHoliday, holidayName: estimatedHoliday, yearCovered: false }
  }
  if (settings.workDays.includes(weekday)) {
    return { isWorkday: true, kind: 'workday', label: null, holidayName: null, yearCovered: false }
  }
  return {
    isWorkday: false,
    kind: 'weekend',
    label: weekday >= 6 ? '周末休息日' : '非工作日',
    holidayName: null,
    yearCovered: false,
  }
}

export function getDayInfo(date: Date, settings: Pick<Settings, 'workDays'>): DayInfo {
  const weekday = getWeekday(date)
  const workday = getWorkdayResult(date, settings)
  const lunar = getLunarCached(date)
  return {
    date,
    dateKey: toDateKey(date),
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    weekday,
    weekdayText: weekdayName(weekday),
    isWorkday: workday.isWorkday,
    kind: workday.kind,
    label: workday.label,
    yearCovered: workday.yearCovered,
    lunarDay: lunar.lunarDay,
    lunarFull: lunar.lunarFull,
    lunarLabel: lunar.lunarLabel,
    solarTerm: lunar.solarTerm,
    festivals: lunar.festivals,
    holidayName: workday.holidayName,
  }
}

export function getMonthDayInfos(year: number, month: number, settings: Pick<Settings, 'workDays'>): DayInfo[] {
  const total = daysInMonth(year, month)
  const list: DayInfo[] = []
  for (let d = 1; d <= total; d++) {
    list.push(getDayInfo(new Date(year, month - 1, d), settings))
  }
  return list
}

export function getMonthCalendar(year: number, month: number, settings: Pick<Settings, 'workDays'>, today = new Date()): CalendarCell[] {
  const todayKey = toDateKey(today)
  return buildMonthGrid(year, month).map((date) => {
    if (!date) return { date: null, dateKey: null, day: null, inMonth: false, info: null, isToday: false }
    const inMonth = date.getFullYear() === year && date.getMonth() + 1 === month
    const info = getDayInfo(date, settings)
    return {
      date,
      dateKey: info.dateKey,
      day: info.day,
      inMonth,
      info,
      isToday: info.dateKey === todayKey,
    }
  })
}

export function getMonthStats(year: number, month: number, settings: Pick<Settings, 'workDays'>): MonthStats {
  const infos = getMonthDayInfos(year, month, settings)
  let workdays = 0
  let holidays = 0
  let makeupWorkdays = 0
  for (const info of infos) {
    if (info.isWorkday) workdays++
    if (info.kind === 'holiday') holidays++
    if (info.kind === 'makeup') makeupWorkdays++
  }
  return {
    totalDays: infos.length,
    workdays,
    restDays: infos.length - workdays,
    holidays,
    makeupWorkdays,
    yearCovered: getHolidayYearMeta(year).covered,
  }
}

export function monthKeyOf(year: number, month: number): string {
  return toMonthKey(year, month)
}
