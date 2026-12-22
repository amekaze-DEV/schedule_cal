import ExcelJS from 'exceljs'
import { calculateSchedule } from './calc'
import {
  formatDateTimeFull,
  formatDateTimeShort,
  formatMonthCN,
  formatWorkPeriods,
  getSettlementRange,
  pad2,
  toDateKey,
  weekdayName,
} from './datetime'
import { getHolidayYearMeta, getMonthDayInfos, getMonthStats } from './holidays'
import { scheduleKey } from './keys'
import { resolveInheritedMonthStartGradeId } from './schedule'
import { createBlankRow } from './seed'
import type { AppData, DayInfo, RowCalc, RowIssue } from './types'

const FONT_NAME = 'Microsoft YaHei'
const C = {
  primary: 'FF006A60',
  primaryDark: 'FF004F47',
  primaryContainer: 'FF9CF2E4',
  onPrimaryContainer: 'FF00201C',
  surfaceLow: 'FFF0F5F2',
  surfaceAlt: 'FFF7FAF8',
  outline: 'FFC5D2CD',
  text: 'FF171D1B',
  textMuted: 'FF3F4946',
  white: 'FFFFFFFF',
  amberFill: 'FFFFF4E0',
  amberText: 'FF7A4B00',
  redFill: 'FFFFE8E5',
  redText: 'FF9A1B1B',
  grayFill: 'FFF1F4F3',
  grayText: 'FF4F5A56',
  tealFill: 'FFE3F7F2',
  successText: 'FF1B6B3A',
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: C.outline } },
  left: { style: 'thin', color: { argb: C.outline } },
  bottom: { style: 'thin', color: { argb: C.outline } },
  right: { style: 'thin', color: { argb: C.outline } },
}

/** 将本地日期时间转为 Excel 1900 日期序列号，避免 UTC 时区偏移 */
function dateToSerial(date: Date): number {
  const utc = Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
  )
  return utc / 86400000 + 25569
}

function applyTitle(ws: ExcelJS.Worksheet, title: string, subtitle: string, columnCount: number): void {
  ws.mergeCells(1, 1, 1, columnCount)
  const titleCell = ws.getCell(1, 1)
  titleCell.value = title
  titleCell.font = { name: FONT_NAME, size: 15, bold: true, color: { argb: C.white } }
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.primaryDark } }
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
  ws.getRow(1).height = 32

  ws.mergeCells(2, 1, 2, columnCount)
  const subCell = ws.getCell(2, 1)
  subCell.value = subtitle
  subCell.font = { name: FONT_NAME, size: 9.5, color: { argb: C.textMuted } }
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.surfaceLow } }
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true }
  ws.getRow(2).height = 26
}

function applyHeaderRow(ws: ExcelJS.Worksheet, rowNumber: number, headers: string[]): void {
  const row = ws.getRow(rowNumber)
  headers.forEach((header, idx) => {
    const cell = ws.getCell(rowNumber, idx + 1)
    cell.value = header
    cell.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: C.white } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.primary } }
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
    cell.border = THIN_BORDER
  })
  row.height = 30
}

function setWidths(ws: ExcelJS.Worksheet, widths: number[]): void {
  widths.forEach((width, idx) => {
    ws.getColumn(idx + 1).width = width
  })
}

function styleDataCell(
  cell: ExcelJS.Cell,
  opts: {
    align?: 'left' | 'center' | 'right'
    fill?: string
    color?: string
    bold?: boolean
    numFmt?: string
    wrap?: boolean
    size?: number
  } = {},
): void {
  cell.font = { name: FONT_NAME, size: opts.size ?? 10, bold: opts.bold ?? false, color: { argb: opts.color ?? C.text } }
  cell.alignment = { vertical: 'middle', horizontal: opts.align ?? 'center', wrapText: opts.wrap ?? false }
  cell.border = THIN_BORDER
  if (opts.fill) {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.fill } }
  }
  if (opts.numFmt) cell.numFmt = opts.numFmt
}

function rowFill(row: RowCalc): string | undefined {
  if (row.status === 'error') return C.redFill
  if (row.status === 'warning') return C.amberFill
  if (row.status === 'incomplete') return C.grayFill
  return undefined
}

function transitionSourceLabel(row: RowCalc): string {
  if (row.transitionSource === 'auto-hours') return `自动（${row.transitionHint}）`
  if (row.transitionSource === 'auto-qty') return '自动（固定料量）'
  if (row.transitionSource === 'manual') return '手动填写'
  return '—'
}

function issueLevelLabel(severity: RowIssue['severity']): string {
  if (severity === 'error') return '冲突'
  if (severity === 'warning') return '提醒'
  return '待完善'
}

function issueLevelStyle(severity: RowIssue['severity']): { fill: string; color: string } {
  if (severity === 'error') return { fill: C.redFill, color: C.redText }
  if (severity === 'warning') return { fill: C.amberFill, color: C.amberText }
  return { fill: C.grayFill, color: C.grayText }
}

export function defaultExportFileName(deviceName: string, year: number, month: number): string {
  const safe = deviceName.replace(/[\\/:*?"<>|]/g, '_')
  return `实际产量核算_${safe}_${year}-${pad2(month)}.xlsx`
}

function buildScheduleSheet(
  wb: ExcelJS.Workbook,
  data: AppData,
  deviceName: string,
  year: number,
  month: number,
  calc: ReturnType<typeof calculateSchedule>,
): void {
  const ws = wb.addWorksheet('排程计算', { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] })
  const { settings } = data
  applyTitle(
    ws,
    `排产计算表 · ${deviceName} · ${formatMonthCN(year, month)}`,
    `工作时段 ${formatWorkPeriods(settings.workPeriods)} ｜ 负荷默认取生产牌号默认负荷，可手动修改；理论生产时长 =（计划产量 + 切入过渡料）÷ 负荷；理论下次切换 = 切入时间 + 理论时长 ｜ 最后一行切出时间留空表示生产至月末`,
    11,
  )
  const headers = [
    '序号',
    '切入时间',
    '切出时间',
    '生产牌号',
    '计划产量(t)',
    '切入过渡料(t)',
    '负荷(t/h)',
    '理论生产时长(h)',
    '理论生产时长(天)',
    '理论下次切换',
    '排程检查',
  ]
  applyHeaderRow(ws, 4, headers)
  setWidths(ws, [6, 18, 18, 12, 12, 13, 10, 16, 16, 18, 44])

  const firstDataRow = 5
  calc.rows.forEach((row, idx) => {
    const r = firstDataRow + idx
    const fill = row.isMonthStart ? C.amberFill : rowFill(row)
    ws.getRow(r).height = 30
    const cells: ExcelJS.Cell[] = []
    for (let c = 1; c <= 11; c++) cells.push(ws.getCell(r, c))

    cells[0].value = idx + 1
    styleDataCell(cells[0], { fill, bold: row.isMonthStart })

    if (row.isMonthStart) {
      cells[1].value = '月初'
      styleDataCell(cells[1], { fill, bold: true })
    } else if (row.startDate) {
      cells[1].value = dateToSerial(row.startDate)
      styleDataCell(cells[1], { fill, numFmt: 'yyyy-mm-dd hh:mm' })
    } else {
      cells[1].value = '—'
      styleDataCell(cells[1], { fill, color: C.grayText })
    }

    if (row.endTime && row.endDate) {
      cells[2].value = dateToSerial(row.endDate)
      styleDataCell(cells[2], { fill, numFmt: 'yyyy-mm-dd hh:mm' })
    } else if (row.isMonthEnd) {
      cells[2].value = '月末'
      styleDataCell(cells[2], { fill, bold: true, color: C.grayText })
    } else {
      cells[2].value = ''
      styleDataCell(cells[2], { fill, color: C.grayText })
    }

    cells[3].value = row.gradeName || '—'
    styleDataCell(cells[3], { fill, bold: row.isMonthStart })

    cells[4].value = row.plannedQty ?? ''
    styleDataCell(cells[4], {
      fill,
      align: 'right',
      numFmt: row.plannedQty != null ? '#,##0.00' : undefined,
      color: row.plannedQty == null ? C.grayText : C.text,
    })
    cells[5].value = row.transitionQty ?? (row.isMonthStart ? '—' : '')
    styleDataCell(cells[5], {
      fill,
      align: 'right',
      numFmt: row.transitionQty != null ? '#,##0.00' : undefined,
      color: row.transitionQty == null ? C.grayText : C.text,
    })
    cells[6].value = row.load ?? ''
    styleDataCell(cells[6], { fill, align: 'right', numFmt: '0.00' })

    if (row.durationHours == null) {
      cells[7].value = '—'
      styleDataCell(cells[7], { fill, color: C.grayText })
      cells[8].value = '—'
      styleDataCell(cells[8], { fill, color: C.grayText })
      cells[9].value = '—'
      styleDataCell(cells[9], { fill, color: C.grayText })
    } else {
      cells[7].value = {
        formula: row.isMonthStart
          ? `IF(OR(NOT(ISNUMBER(E${r})),G${r}=""),"",E${r}/G${r})`
          : `IF(OR(NOT(ISNUMBER(E${r})),F${r}="",G${r}=""),"",(E${r}+F${r})/G${r})`,
        result: row.durationHours,
      }
      styleDataCell(cells[7], { fill, align: 'right', numFmt: '0.00' })
      cells[8].value = {
        formula: `IF(H${r}="","",H${r}/24)`,
        result: row.durationHours / 24,
      }
      styleDataCell(cells[8], { fill, align: 'right', numFmt: '0.000' })
      if (row.nextSwitch) {
        cells[9].value = {
          formula: `IF(OR(B${r}="",H${r}=""),"",B${r}+H${r}/24)`,
          result: dateToSerial(row.nextSwitch),
        }
        styleDataCell(cells[9], { fill, numFmt: 'yyyy-mm-dd hh:mm' })
      } else {
        cells[9].value = '—'
        styleDataCell(cells[9], { fill, color: C.grayText })
      }
    }

    const issueText = row.issues.length > 0 ? row.issues.map((issue) => issue.message).join('；') : '通过'
    cells[10].value = issueText
    styleDataCell(cells[10], {
      fill,
      align: 'left',
      wrap: true,
      color:
        row.status === 'error'
          ? C.redText
          : row.status === 'warning'
            ? C.amberText
            : row.status === 'incomplete'
              ? C.grayText
              : C.successText,
      size: 9,
    })
  })

  const summaryRow = firstDataRow + calc.rows.length
  const lastDataRow = summaryRow - 1
  ws.mergeCells(summaryRow, 1, summaryRow, 7)
  const labelCell = ws.getCell(summaryRow, 1)
  labelCell.value = '合计'
  labelCell.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: C.onPrimaryContainer } }
  labelCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.primaryContainer } }
  labelCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
  for (let c = 1; c <= 11; c++) {
    const cell = ws.getCell(summaryRow, c)
    cell.border = THIN_BORDER
    if (c > 7) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.primaryContainer } }
      cell.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: C.onPrimaryContainer } }
      cell.alignment = { vertical: 'middle', horizontal: c === 11 ? 'left' : 'right' }
    }
  }
  if (lastDataRow >= firstDataRow) {
    ws.getCell(summaryRow, 8).value = {
      formula: `SUM(H${firstDataRow}:H${lastDataRow})`,
      result: calc.totals.durationHoursTotal,
    }
    ws.getCell(summaryRow, 8).numFmt = '0.00'
    ws.getCell(summaryRow, 9).value = {
      formula: `SUM(I${firstDataRow}:I${lastDataRow})`,
      result: calc.totals.durationHoursTotal / 24,
    }
    ws.getCell(summaryRow, 9).numFmt = '0.000'
  }
  ws.getCell(summaryRow, 11).value = `排程问题 ${calc.problemCount} 项 · 待完善 ${calc.incompleteCount} 行`
  ws.getCell(summaryRow, 11).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
  ws.getCell(summaryRow, 11).font = { name: FONT_NAME, size: 9, bold: true, color: { argb: C.onPrimaryContainer } }
  ws.getRow(summaryRow).height = 28

  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: 11 } }
}

function buildActualSheet(wb: ExcelJS.Workbook, data: AppData, deviceName: string, year: number, month: number, calc: ReturnType<typeof calculateSchedule>): void {
  const ws = wb.addWorksheet('实际产量核算', { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] })
  const range = getSettlementRange(year, month)
  applyTitle(
    ws,
    `实际产量核算 · ${deviceName} · ${formatMonthCN(year, month)}`,
    `月度结算区间 ${formatDateTimeFull(range.start)} 至 ${formatDateTimeFull(range.end)} ｜ 实际产量 = 实际生产时长 × 负荷（负荷默认取生产牌号默认负荷）；最后一行按月末结算终点计算`,
    8,
  )
  const headers = ['切入时间', '切出时间', '生产牌号', '实际生产时长', '实际产量', '预计过渡料', '计划产量', '差异']
  applyHeaderRow(ws, 4, headers)
  setWidths(ws, [18, 18, 12, 14, 13, 13, 13, 14])

  const firstDataRow = 5
  calc.actualRows.forEach((row, idx) => {
    const r = firstDataRow + idx
    ws.getRow(r).height = 28
    const cells: ExcelJS.Cell[] = []
    for (let c = 1; c <= 8; c++) cells.push(ws.getCell(r, c))

    if (row.isMonthStart) {
      cells[0].value = '月初'
      styleDataCell(cells[0], { fill: C.amberFill, bold: true })
    } else {
      cells[0].value = dateToSerial(row.start)
      styleDataCell(cells[0], { numFmt: 'yyyy-mm-dd hh:mm' })
    }
    if (row.endAutoMonth) {
      cells[1].value = '月末'
      styleDataCell(cells[1], { bold: true, color: C.grayText })
    } else {
      cells[1].value = dateToSerial(row.end)
      styleDataCell(cells[1], { numFmt: 'yyyy-mm-dd hh:mm' })
    }
    cells[2].value = row.gradeName || '—'
    styleDataCell(cells[2])
    cells[3].value = row.runtimeHours
    styleDataCell(cells[3], { align: 'right', numFmt: '0.00' })
    cells[4].value = {
      formula: `D${r}*${row.load}`,
      result: row.actualQty,
    }
    styleDataCell(cells[4], { align: 'right', numFmt: '#,##0.00', bold: true })
    cells[5].value = row.transitionQty ?? ''
    styleDataCell(cells[5], { align: 'right', numFmt: '#,##0.00' })
    cells[6].value = row.plannedQty ?? ''
    styleDataCell(cells[6], { align: 'right', numFmt: '#,##0.00' })
    if (row.variance != null) {
      cells[7].value = {
        formula: `IF(G${r}="","",E${r}-G${r})`,
        result: row.variance,
      }
      styleDataCell(cells[7], {
        align: 'right',
        numFmt: '+#,##0.00;-#,##0.00;0.00',
        color: row.variance < 0 ? C.redText : C.text,
      })
    } else {
      cells[7].value = ''
      styleDataCell(cells[7], { color: C.grayText })
    }
  })

  if (calc.actualRows.length === 0) {
    ws.mergeCells(5, 1, 5, 8)
    const cell = ws.getCell(5, 1)
    cell.value = '暂无排程数据，填写月初牌号与生产时段后自动核算产量。'
    styleDataCell(cell, { align: 'left', fill: C.grayFill, color: C.grayText })
    ws.getRow(5).height = 30
    return
  }

  const summaryRow = firstDataRow + calc.actualRows.length
  const lastDataRow = summaryRow - 1
  ws.mergeCells(summaryRow, 1, summaryRow, 2)
  ws.mergeCells(summaryRow, 4, summaryRow, 5)
  ws.mergeCells(summaryRow, 7, summaryRow, 8)
  for (let c = 1; c <= 8; c++) {
    const cell = ws.getCell(summaryRow, c)
    cell.border = THIN_BORDER
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.primaryContainer } }
    cell.font = { name: FONT_NAME, size: 10, bold: true, color: { argb: C.onPrimaryContainer } }
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  }
  ws.getCell(summaryRow, 1).value = '总产量'
  ws.getCell(summaryRow, 1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
  ws.getCell(summaryRow, 3).value = {
    formula: `SUM(E${firstDataRow}:E${lastDataRow})`,
    result: calc.totals.actualTotal,
  }
  ws.getCell(summaryRow, 3).numFmt = '#,##0.00'
  ws.getCell(summaryRow, 4).value = '总过渡料'
  ws.getCell(summaryRow, 4).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
  ws.getCell(summaryRow, 6).value = {
    formula: `SUM(F${firstDataRow}:F${lastDataRow})`,
    result: calc.totals.actualTransitionTotal,
  }
  ws.getCell(summaryRow, 6).numFmt = '#,##0.00'
  ws.getRow(summaryRow).height = 32
}
function buildIssueSheet(wb: ExcelJS.Workbook, deviceName: string, year: number, month: number, calc: ReturnType<typeof calculateSchedule>): void {
  const ws = wb.addWorksheet('排程检查', { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] })
  applyTitle(
    ws,
    `排程检查 · ${deviceName} · ${formatMonthCN(year, month)}`,
    `排程问题 ${calc.problemCount} 项（冲突 ${calc.errorCount} 项 / 提醒 ${calc.warningCount} 项）· 待完善 ${calc.incompleteCount} 行 ｜ 月度结算区间 ${formatDateTimeFull(getSettlementRange(year, month).start)} 至 ${formatDateTimeFull(getSettlementRange(year, month).end)} ｜ 检查范围：负面清单、非工作日、非工作时段、数据完整性、时间倒挂、超出结算区间`,
    4,
  )
  applyHeaderRow(ws, 4, ['行号', '级别', '类型', '说明'])
  setWidths(ws, [9, 10, 16, 86])
  if (calc.issues.length === 0) {
    ws.mergeCells(5, 1, 5, 4)
    const cell = ws.getCell(5, 1)
    cell.value = '未发现排程问题，排程检查通过。'
    styleDataCell(cell, { align: 'left', fill: C.tealFill, color: C.successText, bold: true })
    ws.getRow(5).height = 28
    return
  }
  calc.issues.forEach((issue, idx) => {
    const r = 5 + idx
    const style = issueLevelStyle(issue.severity)
    ws.getRow(r).height = 26
    const values = [issue.rowIndex + 1, issueLevelLabel(issue.severity), issue.title, issue.message]
    values.forEach((value, c) => {
      const cell = ws.getCell(r, c + 1)
      cell.value = value
      styleDataCell(cell, {
        fill: style.fill,
        color: c === 0 || c === 1 || c === 2 ? style.color : C.text,
        bold: c === 1,
        align: c === 3 ? 'left' : 'center',
        wrap: c === 3,
      })
    })
  })
}

function buildCalendarSheet(
  wb: ExcelJS.Workbook,
  data: AppData,
  deviceName: string,
  year: number,
  month: number,
  calc: ReturnType<typeof calculateSchedule>,
): void {
  const ws = wb.addWorksheet('工作日历', { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] })
  const meta = getHolidayYearMeta(year)
  const stats = getMonthStats(year, month, data.settings)
  applyTitle(
    ws,
    `工作日历 · ${formatMonthCN(year, month)}`,
    `${meta.source} ｜ 本月工作日 ${stats.workdays} 天 · 休息日 ${stats.restDays} 天 · 法定节假日 ${stats.holidays} 天 · 调休上班 ${stats.makeupWorkdays} 天`,
    7,
  )
  applyHeaderRow(ws, 4, ['日期', '星期', '是否工作日', '类型', '节假日/调休说明', '农历', '排产切换安排'])
  setWidths(ws, [13, 8, 11, 13, 20, 20, 48])

  const infos: DayInfo[] = getMonthDayInfos(year, month, data.settings)
  const scheduledByDate = new Map<string, string[]>()
  for (const row of calc.rows) {
    if (!row.endDate || row.isMonthEnd) continue
    const key = toDateKey(row.endDate)
    const list = scheduledByDate.get(key) ?? []
    list.push(
      `第${row.index + 1}行 ${row.gradeName || '未选'} ${pad2(row.endDate.getHours())}:${pad2(row.endDate.getMinutes())}`,
    )
    scheduledByDate.set(key, list)
  }

  infos.forEach((info, idx) => {
    const r = 5 + idx
    ws.getRow(r).height = 24
    const fill = info.kind === 'holiday' ? C.amberFill : info.kind === 'makeup' ? C.tealFill : undefined
    const kindLabel =
      info.kind === 'holiday' ? '法定节假日' : info.kind === 'makeup' ? '调休上班' : info.kind === 'workday' ? '工作日' : '休息日'
    const values = [
      info.dateKey,
      info.weekdayText,
      info.isWorkday ? '是' : '否',
      kindLabel,
      info.label ?? '',
      info.lunarFull,
      (scheduledByDate.get(info.dateKey) ?? []).join('；'),
    ]
    values.forEach((value, c) => {
      const cell = ws.getCell(r, c + 1)
      cell.value = value
      styleDataCell(cell, {
        fill,
        align: c === 6 ? 'left' : c === 0 ? 'center' : 'center',
        color: info.isWorkday ? C.text : c === 2 ? C.amberText : C.text,
        bold: c === 2 && !info.isWorkday,
        wrap: c === 6,
        size: c === 6 ? 9 : 10,
      })
    })
  })

  const summaryRow = 5 + infos.length
  ws.mergeCells(summaryRow, 1, summaryRow, 7)
  const cell = ws.getCell(summaryRow, 1)
  cell.value = `工作日 ${stats.workdays} 天 · 休息日 ${stats.restDays} 天 · 法定节假日 ${stats.holidays} 天 · 调休上班 ${stats.makeupWorkdays} 天${
    meta.covered ? '' : '（未收录该年度法定节假日安排，按每周工作日规则判断）'
  }`
  styleDataCell(cell, { align: 'left', fill: C.surfaceLow, color: C.textMuted, bold: true })
  ws.getRow(summaryRow).height = 26
}

export async function buildWorkbookBuffer(data: AppData, deviceId: string, year: number, month: number): Promise<Uint8Array> {
  const device = data.devices.find((item) => item.id === deviceId) ?? data.devices[0]
  const schedule = data.schedules[scheduleKey(device.id, year, month)]
  const rows = schedule && schedule.rows.length > 0 ? schedule.rows : [createBlankRow()]
  const inheritedGradeId = resolveInheritedMonthStartGradeId(data.schedules, device.id, year, month)
  const calc = calculateSchedule(rows, {
    year,
    month,
    monthStartMode: schedule?.monthStartMode ?? 'custom',
    inheritedGradeId,
    monthStartGradeId: schedule?.monthStartGradeId ?? null,
    settings: data.settings,
    grades: data.grades,
    transitions: data.transitions,
    negativeList: data.negativeList,
  })

  const wb = new ExcelJS.Workbook()
  wb.creator = '排产计算器'
  wb.title = `排产计算 · ${device.name} · ${formatMonthCN(year, month)}`
  wb.subject = '牌号切换排程与检查'
  wb.created = new Date()
  wb.modified = new Date()

  buildActualSheet(wb, data, device.name, year, month, calc)

  const buffer = await wb.xlsx.writeBuffer()
  return new Uint8Array(buffer as ArrayBuffer)
}

export function describeScheduleForExport(data: AppData, deviceId: string, year: number, month: number) {
  const device = data.devices.find((item) => item.id === deviceId) ?? data.devices[0]
  const schedule = data.schedules[scheduleKey(device.id, year, month)]
  const rows = schedule && schedule.rows.length > 0 ? schedule.rows : [createBlankRow()]
  const inheritedGradeId = resolveInheritedMonthStartGradeId(data.schedules, device.id, year, month)
  const calc = calculateSchedule(rows, {
    year,
    month,
    monthStartMode: schedule?.monthStartMode ?? 'custom',
    inheritedGradeId,
    monthStartGradeId: schedule?.monthStartGradeId ?? null,
    settings: data.settings,
    grades: data.grades,
    transitions: data.transitions,
    negativeList: data.negativeList,
  })
  return { device, rows, calc, fileName: defaultExportFileName(device.name, year, month) }
}

export function formatRowSummary(row: RowCalc): string {
  const start = row.startDate ? formatDateTimeShort(row.startDate) : '—'
  const end = row.endTime && row.endDate ? formatDateTimeShort(row.endDate) : row.isMonthEnd ? '月末' : '—'
  return `第${row.index + 1}行 ${start}~${end} ${row.gradeName || '—'} 下次:${row.nextSwitch ? formatDateTimeShort(row.nextSwitch) : '—'}`
}
