import { shiftMonth } from './datetime'
import { scheduleKey } from './keys'
import type { Schedule } from './types'

export interface SwitchPair {
  /** 切出牌号 */
  from: string
  /** 切入牌号 */
  to: string
  /** 完整文案：切出牌号→切入牌号 */
  full: string
  /** 窄容器文案：切入牌号 */
  short: string
}

/** 牌号切换文案：优先展示“切出→切入”，空间不足时退化为“切入xx” */
export function buildSwitchPair(fromName?: string | null, toName?: string | null): SwitchPair {
  const from = fromName?.trim() || '未选'
  const to = toName?.trim() || '未选'
  return { from, to, full: `${from}→${to}`, short: `切入${to}` }
}

/** 某月末生产牌号：最后一行时段的牌号（单行时为月初牌号） */
export function resolveMonthEndGradeId(
  schedules: Record<string, Schedule>,
  deviceId: string,
  year: number,
  month: number,
): string | null {
  const schedule = schedules[scheduleKey(deviceId, year, month)]
  if (!schedule || schedule.rows.length === 0) return null
  if (schedule.rows.length === 1) return schedule.monthStartGradeId ?? null
  const last = schedule.rows[schedule.rows.length - 1]
  return last.gradeId ?? null
}

/** 当前月沿用上月牌号时使用的月初牌号（上月最后一个切入牌号） */
export function resolveInheritedMonthStartGradeId(
  schedules: Record<string, Schedule>,
  deviceId: string,
  year: number,
  month: number,
): string | null {
  const prev = shiftMonth(year, month, -1)
  return resolveMonthEndGradeId(schedules, deviceId, prev.year, prev.month)
}
