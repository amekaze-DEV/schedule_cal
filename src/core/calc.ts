import {
  addHours,
  formatDateTimeFull,
  formatDateTimeShort,
  formatNumber,
  formatWorkPeriods,
  getSettlementRange,
  isTimeInWorkHours,
  parseLocalDateTime,
  weekdayName,
} from './datetime'
import { getWorkdayResult } from './holidays'
import type {
  ActualRow,
  CalcResult,
  Grade,
  IssueSeverity,
  MonthStartCalc,
  MonthStartMode,
  NegativeRule,
  RowCalc,
  RowIssue,
  RowStatus,
  ScheduleRow,
  ScheduleTotals,
  Settings,
  TransitionRule,
} from './types'

export interface CalcContext {
  year: number
  month: number
  settings: Settings
  grades: Grade[]
  transitions: TransitionRule[]
  negativeList: NegativeRule[]
  /** 第一行（月初时段）牌号来源，默认 custom */
  monthStartMode?: MonthStartMode
  /** 沿用上月牌号时的上月末牌号 ID（上月最后一个切入牌号） */
  inheritedGradeId?: string | null
  /** 自定义月初牌号 ID */
  monthStartGradeId?: string | null
}

function isValidPositive(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value) && value > 0
}

function isValidNonNegative(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value) && value >= 0
}

function pairKey(fromId: string, toId: string): string {
  return `${fromId}>${toId}`
}

function statusOf(issues: RowIssue[], complete: boolean): RowStatus {
  if (issues.some((issue) => issue.severity === 'error')) return 'error'
  if (issues.some((issue) => issue.severity === 'warning')) return 'warning'
  if (!complete) return 'incomplete'
  return 'ok'
}

function positiveLoad(value: number | null | undefined): number | null {
  return value != null && Number.isFinite(value) && value > 0 ? value : null
}

export function calculateSchedule(rows: ScheduleRow[], ctx: CalcContext): CalcResult {
  const gradeById = new Map(ctx.grades.map((grade) => [grade.id, grade]))
  const transitionByPair = new Map(ctx.transitions.map((rule) => [pairKey(rule.fromGradeId, rule.toGradeId), rule]))
  const negativeByPair = new Map(ctx.negativeList.map((rule) => [pairKey(rule.fromGradeId, rule.toGradeId), rule]))
  const { settings } = ctx
  const workPeriodsText = formatWorkPeriods(settings.workPeriods)
  const settlement = getSettlementRange(ctx.year, ctx.month)
  const monthStartMode: MonthStartMode = ctx.monthStartMode ?? 'custom'
  const inheritedGradeId = ctx.inheritedGradeId ?? null

  // ---------- 第一行月初时段 ----------
  const effectiveStartGradeId = monthStartMode === 'inherit' ? inheritedGradeId : (ctx.monthStartGradeId ?? null)
  const monthStartGrade = effectiveStartGradeId ? (gradeById.get(effectiveStartGradeId) ?? null) : null
  const startLoadCandidate =
    monthStartMode === 'inherit' && ctx.monthStartGradeId !== inheritedGradeId ? null : (rows[0]?.load ?? null)
  const rawStartLoad = isValidPositive(startLoadCandidate) ? startLoadCandidate : null
  const monthStartLoad =
    rawStartLoad ?? (startLoadCandidate == null ? positiveLoad(monthStartGrade?.defaultLoad) : null)
  const monthStartMissing: string[] = []
  if (!monthStartGrade) {
    monthStartMissing.push(monthStartMode === 'inherit' ? '月初牌号（上月无切入牌号）' : '月初牌号')
  }
  if (monthStartLoad == null) monthStartMissing.push('月初负荷')

  const monthStart: MonthStartCalc = {
    switchDate: settlement.start,
    mode: monthStartMode,
    inherited: monthStartMode === 'inherit',
    gradeId: effectiveStartGradeId,
    grade: monthStartGrade,
    name: monthStartGrade?.name ?? '',
    load: monthStartLoad,
    missingFields: monthStartMissing,
    complete: monthStartGrade != null && monthStartLoad != null,
  }

  const results: RowCalc[] = []
  const lastRowIndex = rows.length - 1

  for (let index = 0; index < rows.length; index++) {
    const raw = rows[index]
    const isMonthStart = index === 0
    const isMonthEnd = index === lastRowIndex

    const gradeId = isMonthStart ? effectiveStartGradeId : (raw.gradeId ?? null)
    const grade = gradeId ? (gradeById.get(gradeId) ?? null) : null
    const gradeName = grade?.name ?? ''
    const prevGradeId =
      index === 0 ? null : index === 1 ? effectiveStartGradeId : (rows[index - 1]?.gradeId ?? null)
    const prevGrade = prevGradeId ? (gradeById.get(prevGradeId) ?? null) : null

    const startDate: Date | null = isMonthStart
      ? settlement.start
      : parseLocalDateTime(rows[index - 1]?.endTime)
    const rawEndTime = typeof raw.endTime === 'string' && raw.endTime.trim() ? raw.endTime.trim() : null
    const endDate: Date | null = parseLocalDateTime(rawEndTime) ?? (isMonthEnd ? settlement.end : null)

    const rawLoad = isValidPositive(raw.load) ? raw.load : null
    const load = isMonthStart ? monthStartLoad : rawLoad ?? (raw.load == null ? positiveLoad(grade?.defaultLoad) : null)
    const plannedQty = isValidPositive(raw.plannedQty) ? raw.plannedQty : null

    let transitionQty: number | null = null
    let transitionSource: RowCalc['transitionSource'] = 'none'
    let transitionHint = ''
    let transitionPresetQty: number | null = null
    const rule =
      !isMonthStart && prevGradeId && gradeId
        ? transitionByPair.get(pairKey(prevGradeId, gradeId))
        : undefined
    if (!isMonthStart) {
      if (rule) {
        transitionPresetQty =
          rule.mode === 'qty'
            ? isValidNonNegative(rule.value)
              ? rule.value
              : null
            : load != null && isValidNonNegative(rule.value)
              ? rule.value * load
              : null
      }
      if (raw.transitionManual) {
        transitionSource = 'manual'
        transitionHint = rule
          ? rule.mode === 'qty'
            ? `规则：固定 ${formatNumber(rule.value)}t`
            : `规则：${formatNumber(rule.value)}h×负荷`
          : '手动填写'
        transitionQty = isValidNonNegative(raw.transitionQty) ? raw.transitionQty : null
      } else if (rule) {
        if (rule.mode === 'qty') {
          transitionSource = 'auto-qty'
          transitionHint = `固定 ${formatNumber(rule.value)}t`
          transitionQty = isValidNonNegative(rule.value) ? rule.value : null
        } else {
          transitionSource = 'auto-hours'
          transitionHint = `${formatNumber(rule.value)}h×负荷`
          transitionQty = load != null && isValidNonNegative(rule.value) ? rule.value * load : null
        }
      }
    }

    const missingFields: string[] = []
    if (!startDate) missingFields.push(isMonthStart ? '月初时间' : '切入时间（上一行切出时间）')
    if (!endDate) missingFields.push('切出时间')
    if (!grade) missingFields.push('生产牌号')
    if (!isMonthStart) {
      if (raw.transitionManual) {
        if (raw.transitionQty == null) missingFields.push('切入过渡料')
        else if (!(raw.transitionQty >= 0)) missingFields.push('切入过渡料（不能为负）')
      } else if (transitionQty == null) {
        const waitingLoad = rule?.mode === 'hours' && load == null
        if (!waitingLoad) missingFields.push('切入过渡料')
      }
    }
    if (isMonthStart) {
      if (load == null) {
        if (raw.load != null && !(raw.load > 0)) missingFields.push('负荷（需大于 0）')
        else missingFields.push('负荷')
      }
    } else if (raw.load == null) {
      if (load == null) missingFields.push('负荷')
    } else if (!(raw.load > 0)) {
      missingFields.push('负荷（需大于 0）')
    }

    // 计划产量为选填：未填写时不计算理论生产时长与理论下次切换，也不报错
    const transitionForDuration = isMonthStart ? 0 : transitionQty
    const durationHours =
      plannedQty != null && load != null && transitionForDuration != null
        ? (plannedQty + transitionForDuration) / load
        : null
    const nextSwitch: Date | null =
      durationHours != null && startDate ? addHours(startDate, durationHours) : null

    const complete: boolean =
      startDate != null &&
      endDate != null &&
      endDate.getTime() > startDate.getTime() &&
      grade != null &&
      load != null &&
      (isMonthStart || transitionQty != null)

    let weekday: number | null = null
    let weekdayText = ''
    let isWorkday: boolean | null = null
    let isWorkHour: boolean | null = null
    let dayKind: RowCalc['dayKind'] = null
    let dayLabel = ''

    const issues: RowIssue[] = []
    const pushIssue = (type: RowIssue['type'], severity: IssueSeverity, title: string, message: string) => {
      issues.push({
        id: `${index}-${type}`,
        rowIndex: index,
        type,
        severity,
        title,
        message,
      })
    }

    const switchOutDate = rawEndTime ? endDate : null
    if (switchOutDate) {
      const weekdayNum = switchOutDate.getDay() === 0 ? 7 : switchOutDate.getDay()
      weekday = weekdayNum
      weekdayText = weekdayName(weekdayNum)
      const workday = getWorkdayResult(switchOutDate, settings)
      isWorkday = workday.isWorkday
      isWorkHour = isTimeInWorkHours(switchOutDate, settings.workPeriods)
      dayKind = workday.kind
      dayLabel = workday.label ?? ''
    }

    if (!isMonthStart && prevGradeId && gradeId) {
      const negative = negativeByPair.get(pairKey(prevGradeId, gradeId))
      if (negative) {
        pushIssue(
          'negative',
          'error',
          '负面清单',
          `禁止顺序 ${prevGrade?.name || '未选'} → ${gradeName || '未选'}${negative.reason ? `：${negative.reason}` : ''}`,
        )
      }
      if (prevGradeId === gradeId) {
        pushIssue(
          'same_grade',
          'error',
          '牌号相同',
          `当前生产牌号不能与上一时段相同（${gradeName || '未选'}），请重新选择`,
        )
      }
    }

    if (startDate && endDate && endDate.getTime() <= startDate.getTime()) {
      pushIssue(
        'time_reversed',
        'error',
        '时间顺序',
        `切出时间（${formatDateTimeShort(endDate)}）不能早于或等于切入时间（${formatDateTimeShort(startDate)}），请调整`,
      )
    }
    if (rawEndTime && endDate) {
      if (endDate.getTime() < settlement.start.getTime() || endDate.getTime() > settlement.end.getTime()) {
        pushIssue(
          'out_of_range',
          'error',
          '超出结算区间',
          `切出时间（${formatDateTimeFull(endDate)}）超出本月结算区间（${formatDateTimeFull(settlement.start)} 至 ${formatDateTimeFull(settlement.end)}）`,
        )
      }
    }
    if (switchOutDate) {
      if (isWorkday === false) {
        const reason = dayLabel || (weekday != null && weekday >= 6 ? '周末休息日' : '非工作日')
        pushIssue(
          'non_workday',
          'warning',
          '非工作日',
          `${switchOutDate.getMonth() + 1}月${switchOutDate.getDate()}日 ${weekdayText} 属于${reason}`,
        )
      }
      if (isWorkHour === false) {
        const hhmm = `${String(switchOutDate.getHours()).padStart(2, '0')}:${String(switchOutDate.getMinutes()).padStart(2, '0')}`
        pushIssue('non_workhours', 'error', '非工作时段', `${hhmm} 不在工作时段 ${workPeriodsText} 内`)
      }
    }

    if (missingFields.length > 0) {
      pushIssue('incomplete', 'info', '待完善', `待完善：${missingFields.join('、')}`)
    }

    const calc: RowCalc = {
      index,
      raw,
      grade,
      gradeId,
      gradeName,
      prevGradeId,
      startDate,
      endDate,
      endTime: rawEndTime,
      transitionQty,
      transitionPresetQty,
      transitionSource,
      transitionHint,
      hasTransitionRule: !!rule,
      load,
      plannedQty,
      durationHours,
      nextSwitch,
      nextSwitchTime: nextSwitch ? nextSwitch.toISOString() : null,
      weekday,
      weekdayText,
      isWorkday,
      isWorkHour,
      dayKind,
      dayLabel,
      complete,
      isMonthStart,
      isMonthEnd,
      missingFields,
      issues,
      status: statusOf(issues, complete),
    }
    results.push(calc)
  }

  // ---------- 实际产量核算：每个生产时段对应一行 ----------
  const actualRows: ActualRow[] = []
  for (const row of results) {
    if (!row.startDate || !row.endDate) continue
    if (row.endDate.getTime() <= row.startDate.getTime()) continue
    const load = row.load
    if (load == null) continue
    const startMs = Math.max(row.startDate.getTime(), settlement.start.getTime())
    const endMs = Math.min(row.endDate.getTime(), settlement.end.getTime())
    if (endMs <= startMs) continue
    const runtimeHours = (endMs - startMs) / 3600000
    const actualQty = load * runtimeHours
    const plannedQty = row.plannedQty
    const kind: ActualRow['kind'] = row.isMonthStart ? 'opening' : row.isMonthEnd ? 'closing' : 'switch'
    actualRows.push({
      id: `actual-${row.raw.id}`,
      kind,
      rowIndex: row.index,
      isMonthStart: row.isMonthStart,
      isMonthEnd: row.isMonthEnd,
      endAutoMonth: row.isMonthEnd && row.endTime == null,
      start: new Date(startMs),
      end: new Date(endMs),
      runtimeHours,
      gradeName: row.gradeName,
      load,
      actualQty,
      transitionQty: row.transitionQty,
      plannedQty,
      variance: plannedQty != null ? actualQty - plannedQty : null,
      completionRate: plannedQty != null && plannedQty > 0 ? actualQty / plannedQty : null,
    })
  }

  const issues: RowIssue[] = results.flatMap((row) => row.issues)
  const errorCount = issues.filter((issue) => issue.severity === 'error').length
  const warningCount = issues.filter((issue) => issue.severity === 'warning').length
  const incompleteCount = issues.filter((issue) => issue.type === 'incomplete').length

  const plannedTotal = results.reduce((sum, row) => sum + (row.plannedQty ?? 0), 0)
  const transitionTotal = results.reduce((sum, row) => sum + (row.transitionQty ?? 0), 0)
  const durationHoursTotal = results.reduce((sum, row) => sum + (row.durationHours ?? 0), 0)
  const actualPlannedTotal = actualRows.reduce((sum, row) => sum + (row.plannedQty ?? 0), 0)
  const actualTotal = actualRows.reduce((sum, row) => sum + row.actualQty, 0)
  const actualTransitionTotal = actualRows.reduce((sum, row) => sum + (row.transitionQty ?? 0), 0)

  const firstSwitch = results.find((row) => !row.isMonthEnd && row.endDate)?.endDate ?? null
  let lastNextSwitch: Date | null = null
  for (const row of results) {
    if (row.nextSwitch) lastNextSwitch = row.nextSwitch
  }

  const totals: ScheduleTotals = {
    rowCount: rows.length,
    completeRows: results.filter((row) => row.complete).length,
    plannedTotal,
    transitionTotal,
    durationHoursTotal,
    switchCount: results.filter((row) => row.grade && (row.isMonthStart || row.transitionQty != null)).length,
    actualPlannedTotal,
    actualTotal,
    actualTransitionTotal,
    varianceTotal: actualTotal - actualPlannedTotal,
    firstSwitch,
    lastNextSwitch,
  }

  return {
    rows: results,
    monthStart,
    totals,
    issues,
    actualRows,
    settlementStart: settlement.start,
    settlementEnd: settlement.end,
    problemCount: errorCount + warningCount,
    incompleteCount,
    errorCount,
    warningCount,
  }
}

export function summarizeStatus(calc: CalcResult): string {
  if (calc.errorCount > 0) return `${calc.errorCount} 项冲突`
  if (calc.warningCount > 0) return `${calc.warningCount} 项需关注`
  return '检查通过'
}
