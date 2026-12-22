export const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
export const WEEKDAY_SHORT = ['一', '二', '三', '四', '五', '六', '日']

export function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** JS getDay(): 0=周日 ... 6=周六 -> ISO 1=周一 ... 7=周日 */
export function getWeekday(date: Date): number {
  const d = date.getDay()
  return d === 0 ? 7 : d
}

export function weekdayName(weekday: number): string {
  return WEEKDAY_NAMES[weekday - 1] ?? ''
}

export function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function toMonthKey(year: number, month: number): string {
  return `${year}-${pad2(month)}`
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** 解析本地时间字符串 YYYY-MM-DDTHH:mm（也兼容空格分隔） */
export function parseLocalDateTime(value: string | null | undefined): Date | null {
  if (!value) return null
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/)
  if (!match) return null
  const [, y, mo, d, h, mi] = match
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), 0, 0)
  if (Number.isNaN(date.getTime())) return null
  return date
}

export function formatLocalDateTime(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function formatDateKey(date: Date): string {
  return toDateKey(date)
}

export function formatDateTimeShort(date: Date | null): string {
  if (!date) return '—'
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function formatDateTimeFull(date: Date | null): string {
  if (!date) return '—'
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function formatDateCN(date: Date): string {
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

export function formatMonthCN(year: number, month: number): string {
  return `${year}年${month}月`
}

export function floorToHour(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), 0, 0, 0)
}

export function roundToMinute(date: Date): Date {
  const ms = 60 * 1000
  const rounded = new Date(Math.round(date.getTime() / ms) * ms)
  rounded.setSeconds(0, 0)
  return rounded
}

export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 3600 * 1000)
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate()
}

/** 以周一为一周起始，返回 42 个格子（6 行） */
export function buildMonthGrid(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month - 1, 1)
  const firstWeekday = getWeekday(first) // 1..7
  const total = daysInMonth(year, month)
  const cells: (Date | null)[] = []
  for (let i = 1; i < firstWeekday; i++) {
    cells.push(new Date(year, month - 1, 1 - (firstWeekday - i)))
  }
  for (let d = 1; d <= total; d++) {
    cells.push(new Date(year, month - 1, d))
  }
  while (cells.length < 42) {
    const last = cells[cells.length - 1] as Date
    cells.push(addDays(last, 1))
  }
  return cells
}

export function parseTimeToMinutes(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const h = Number(match[1])
  const m = Number(match[2])
  if (h < 0 || h > 23 || m < 0 || m > 59) return null
  return h * 60 + m
}

export function minutesToTime(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`
}

export function isTimeInWorkHours(date: Date, periods: Array<{ start: string; end: string }>): boolean {
  const minutes = date.getHours() * 60 + date.getMinutes()
  for (const period of periods) {
    const start = parseTimeToMinutes(period.start)
    const end = parseTimeToMinutes(period.end)
    if (start == null || end == null || start >= end) continue
    if (minutes >= start && minutes < end) return true
  }
  return false
}

export function formatWorkPeriods(periods: Array<{ start: string; end: string }>): string {
  if (!periods || periods.length === 0) return '未设置'
  return periods.map((period) => `${period.start}–${period.end}`).join('、')
}

export function workPeriodsMinutes(periods: Array<{ start: string; end: string }>): number {
  return periods.reduce((sum, period) => {
    const start = parseTimeToMinutes(period.start)
    const end = parseTimeToMinutes(period.end)
    return start != null && end != null && end > start ? sum + (end - start) : sum
  }, 0)
}

const numberFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const fixed2Formatter = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function formatNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return numberFormatter.format(value)
}

export function formatNumber2(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return fixed2Formatter.format(value)
}

export function formatSigned(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  const text = digits === 2 ? formatNumber2(abs) : numberFormatter.format(Number(abs.toFixed(digits)))
  if (value > 0) return `+${text}`
  if (value < 0) return `-${text}`
  return text
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${(value * 100).toFixed(digits)}%`
}

export function formatHours(hours: number | null | undefined, digits = 2): string {
  if (hours == null || !Number.isFinite(hours)) return '—'
  return `${hours.toFixed(digits)} h`
}

export function formatDurationLong(hours: number | null | undefined): string {
  if (hours == null || !Number.isFinite(hours) || hours < 0) return '—'
  const totalMinutes = Math.round(hours * 60)
  const d = Math.floor(totalMinutes / 1440)
  const h = Math.floor((totalMinutes % 1440) / 60)
  const m = totalMinutes % 60
  if (d > 0) return `${d} 天 ${h} 小时`
  if (h > 0) return `${h} 小时 ${m} 分`
  return `${m} 分钟`
}

export function formatDurationCompact(hours: number | null | undefined): string {
  if (hours == null || !Number.isFinite(hours) || hours < 0) return '—'
  const totalMinutes = Math.round(hours * 60)
  const d = Math.floor(totalMinutes / 1440)
  const h = Math.floor((totalMinutes % 1440) / 60)
  const m = totalMinutes % 60
  if (d > 0) return `${d}天${h}小时`
  if (h > 0) return `${h}小时${m}分`
  return `${m}分`
}

/** 理论时长显示：XXXh/X天 */
export function formatDurationHoursDays(hours: number | null | undefined): string {
  if (hours == null || !Number.isFinite(hours) || hours < 0) return '—'
  return `${hours.toFixed(2)}h/${(hours / 24).toFixed(2)}天`
}

/** 统一时间显示：年月日时分 + 周几 */
export function formatDateTimeWithWeekday(date: Date | null | undefined): string {
  if (!date) return '—'
  return `${formatDateTimeFull(date)} ${weekdayName(getWeekday(date))}`
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '尚未同步'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '尚未同步'
  return formatDateTimeFull(date)
}

export function nowLocalDateTime(): string {
  return formatLocalDateTime(new Date())
}

export function toIsoNow(): string {
  return new Date().toISOString()
}

export function startOfMonth(year: number, month: number): Date {
  return new Date(year, month - 1, 1)
}

export interface SettlementRange {
  /** 上月最后一天 06:00 */
  start: Date
  /** 本月最后一天 06:00 */
  end: Date
}

/** 月度结算区间：上月最后一天早上 6 点至本月最后一天早上 6 点 */
export function getSettlementRange(year: number, month: number): SettlementRange {
  return {
    start: new Date(year, month - 1, 0, 6, 0, 0, 0),
    end: new Date(year, month, 0, 6, 0, 0, 0),
  }
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(year, month - 1 + delta, 1)
  return { year: d.getFullYear(), month: d.getMonth() + 1 }
}
