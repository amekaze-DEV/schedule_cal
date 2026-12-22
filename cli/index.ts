#!/usr/bin/env node
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { calculateSchedule } from '../src/core/calc'
import {
  formatDateTimeFull,
  formatNumber,
  formatWorkPeriods,
  getSettlementRange,
  minutesToTime,
  parseLocalDateTime,
  parseTimeToMinutes,
  toIsoNow,
  toMonthKey,
} from '../src/core/datetime'
import { getMonthStats } from '../src/core/holidays'
import { newId, normalizeText, scheduleKey } from '../src/core/keys'
import { createBlankRow, createSeedData, createSeedStore, SEED_DEVICE_ID, SEED_MONTH, SEED_YEAR } from '../src/core/seed'
import { resolveInheritedMonthStartGradeId } from '../src/core/schedule'
import {
  APP_VERSION,
  createBackupFile,
  createSyncEnvelope,
  normalizeLocalStore,
  parseImportPayload,
  syncRemoteFileName,
} from '../src/core/storage'
import type { AppData, Device, Grade, LocalStore, ScheduleRow, Settings, ThemeMode, TransitionMode, TransitionRule, WorkPeriod } from '../src/core/types'
import { buildWorkbookBuffer, defaultExportFileName } from '../src/core/xlsx'

type Flags = Record<string, string | boolean>

function parseArgs(argv: string[]): { positional: string[]; flags: Flags } {
  const positional: string[] = []
  const flags: Flags = {}
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === '--') {
      positional.push(...argv.slice(i + 1))
      break
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=')
      if (eq > 2) {
        flags[token.slice(2, eq)] = token.slice(eq + 1)
      } else {
        const key = token.slice(2)
        const next = argv[i + 1]
        if (next != null && !next.startsWith('--')) {
          flags[key] = next
          i++
        } else {
          flags[key] = true
        }
      }
    } else if (token === '-h') {
      flags.help = true
    } else {
      positional.push(token)
    }
  }
  return { positional, flags }
}

const str = (flags: Flags, key: string, fallback = ''): string => (typeof flags[key] === 'string' ? (flags[key] as string) : fallback)
const has = (flags: Flags, key: string): boolean => flags[key] === true || typeof flags[key] === 'string'

function numFlag(flags: Flags, key: string): number | null {
  const raw = flags[key]
  if (typeof raw !== 'string' || raw.trim() === '') return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

function dataFilePath(flags: Flags): string {
  const override = str(flags, 'data')
  if (override) return path.resolve(override)
  const dir = process.env.SCHEDULECAL_USER_DATA
    ? path.resolve(process.env.SCHEDULECAL_USER_DATA)
    : path.join(process.env.APPDATA || path.join(process.env.USERPROFILE || process.cwd(), 'AppData', 'Roaming'), 'ScheduleCalc')
  return path.join(dir, 'data.json')
}

function schedulesFilePath(file: string): string {
  return path.join(path.dirname(file), 'schedules.json')
}

async function loadStore(file: string): Promise<LocalStore> {
  let raw: unknown
  try {
    raw = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return createSeedStore()
    throw error
  }
  // 旧版单文件结构 { schemaVersion, data, ui } 直接兼容
  if (raw && typeof raw === 'object' && (raw as Record<string, unknown>).data && Object.prototype.hasOwnProperty.call(raw, 'ui')) {
    return normalizeLocalStore(raw)
  }
  let schedules: Record<string, unknown> = {}
  try {
    const schedulesRaw = JSON.parse((await readFile(schedulesFilePath(file), 'utf8')).replace(/^\uFEFF/, '')) as { schedules?: Record<string, unknown> }
    schedules = schedulesRaw.schedules ?? {}
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const master = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const { ui, ...masterData } = master
  return normalizeLocalStore({
    schemaVersion: 1,
    data: { ...masterData, schedules },
    ui,
  })
}

async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(temp, JSON.stringify(value, null, 2), 'utf8')
  await rename(temp, file)
}

/** 拆分保存：data.json 保存主数据与界面状态，schedules.json 保存排程记录 */
async function saveStore(file: string, store: LocalStore): Promise<void> {
  const { schedules, ...masterData } = store.data
  await writeJsonAtomic(file, { ...masterData, ui: store.ui })
  await writeJsonAtomic(schedulesFilePath(file), {
    schemaVersion: 1,
    updatedAt: store.data.meta.updatedAt,
    schedules,
  })
}

function touch(store: LocalStore, schedule?: { updatedAt: string }): void {
  const now = toIsoNow()
  store.data.meta.updatedAt = now
  if (schedule) schedule.updatedAt = now
}

function resolveDevice(data: AppData, ref: string): Device {
  const target = normalizeText(ref)
  const found = data.devices.find((d) => d.id === ref || normalizeText(d.name) === target)
  if (!found) throw new Error(`未找到装置「${ref}」。可用装置：${data.devices.map((d) => d.name).join('、')}`)
  return found
}

function resolveGrade(data: AppData, ref: string): Grade {
  const target = normalizeText(ref)
  const exact = data.grades.find((g) => g.id === ref)
  if (exact) return exact
  const matches = data.grades.filter((g) => normalizeText(g.name) === target)
  if (matches.length === 0) throw new Error(`未找到牌号「${ref}」。可用牌号：${data.grades.map((g) => g.name).join('、')}`)
  if (matches.length > 1) throw new Error(`牌号「${ref}」在多个装置中存在，请使用牌号 ID 指定`)
  return matches[0]
}

function parseMonth(text: string): { year: number; month: number } {
  const match = text.trim().match(/^(\d{4})-(\d{1,2})$/)
  if (!match) throw new Error('月份格式应为 YYYY-MM，例如 2027-01')
  const year = Number(match[1])
  const month = Number(match[2])
  if (year < 2000 || year > 2100 || month < 1 || month > 12) throw new Error('月份超出有效范围')
  return { year, month }
}

function ensureSchedule(data: AppData, deviceId: string, year: number, month: number) {
  const key = scheduleKey(deviceId, year, month)
  let schedule = data.schedules[key]
  if (!schedule || schedule.rows.length === 0) {
    const inherited = resolveInheritedMonthStartGradeId(data.schedules, deviceId, year, month)
    const mode = inherited ? 'inherit' : 'custom'
    const row = createBlankRow()
    row.load = data.grades.find((grade) => grade.id === inherited)?.defaultLoad ?? null
    schedule = {
      rows: [row],
      updatedAt: toIsoNow(),
      monthStartMode: mode,
      monthStartGradeId: inherited,
    }
    data.schedules[key] = schedule
  }
  return schedule
}

const round = (value: number | null | undefined, digits = 4): number | null =>
  value == null || !Number.isFinite(value) ? null : Number(value.toFixed(digits))

function buildPayload(data: AppData, deviceRef: string, monthText: string) {
  const device = resolveDevice(data, deviceRef)
  const { year, month } = parseMonth(monthText)
  const schedule = ensureSchedule(data, device.id, year, month)
  const inheritedGradeId = resolveInheritedMonthStartGradeId(data.schedules, device.id, year, month)
  const inheritedGradeName = inheritedGradeId
    ? (data.grades.find((grade) => grade.id === inheritedGradeId)?.name ?? '')
    : ''
  const calc = calculateSchedule(schedule.rows, {
    year,
    month,
    monthStartMode: schedule.monthStartMode,
    inheritedGradeId,
    monthStartGradeId: schedule.monthStartGradeId,
    settings: data.settings,
    grades: data.grades,
    transitions: data.transitions,
    negativeList: data.negativeList,
  })
  return { device, year, month, calc, settings: data.settings, schedule, inheritedGradeId, inheritedGradeName }
}

function calcJson(payload: ReturnType<typeof buildPayload>) {
  const { device, year, month, calc, settings } = payload
  return {
    appVersion: APP_VERSION,
    device: { id: device.id, name: device.name, code: device.code },
    year,
    month,
    monthKey: toMonthKey(year, month),
    settings,
    rows: calc.rows.map((row) => ({
      index: row.index + 1,
      isMonthStart: row.isMonthStart,
      isMonthEnd: row.isMonthEnd,
      startTime: row.isMonthStart ? '月初' : row.startDate ? formatDateTimeFull(row.startDate) : null,
      endTime: row.endTime && row.endDate ? formatDateTimeFull(row.endDate) : row.isMonthEnd ? '月末' : null,
      grade: row.gradeName || null,
      prevGrade: row.prevGradeId || null,
      weekday: row.weekdayText || null,
      isWorkday: row.isWorkday,
      isWorkHour: row.isWorkHour,
      plannedQty: row.plannedQty,
      transitionQty: round(row.transitionQty, 4),
      transitionSource: row.transitionSource,
      load: row.load,
      durationHours: round(row.durationHours, 4),
      nextSwitch: row.nextSwitch ? formatDateTimeFull(row.nextSwitch) : null,
      complete: row.complete,
      status: row.status,
      missingFields: row.missingFields,
      issues: row.issues.map((i) => ({ type: i.type, severity: i.severity, title: i.title, message: i.message })),
    })),
    monthStart: {
      time: formatDateTimeFull(calc.monthStart.switchDate),
      mode: calc.monthStart.mode,
      inherited: calc.monthStart.inherited,
      gradeId: calc.monthStart.gradeId,
      gradeName: calc.monthStart.name || null,
      load: calc.monthStart.load,
      complete: calc.monthStart.complete,
      missingFields: calc.monthStart.missingFields,
    },
    actualRows: calc.actualRows.map((row) => ({
      kind: row.kind,
      rowIndex: row.rowIndex + 1,
      isMonthStart: row.isMonthStart,
      isMonthEnd: row.isMonthEnd,
      endAutoMonth: row.endAutoMonth,
      start: formatDateTimeFull(row.start),
      end: formatDateTimeFull(row.end),
      grade: row.gradeName || null,
      runtimeHours: round(row.runtimeHours, 4),
      load: row.load,
      actualQty: round(row.actualQty, 4),
      transitionQty: round(row.transitionQty, 4),
      plannedQty: row.plannedQty,
      variance: round(row.variance, 4),
      completionRate: round(row.completionRate, 6),
    })),
    totals: {
      rowCount: calc.totals.rowCount,
      completeRows: calc.totals.completeRows,
      plannedTotal: calc.totals.plannedTotal,
      transitionTotal: round(calc.totals.transitionTotal, 4),
      durationHoursTotal: round(calc.totals.durationHoursTotal, 4),
      switchCount: calc.totals.switchCount,
      actualPlannedTotal: round(calc.totals.actualPlannedTotal, 4),
      actualTotal: round(calc.totals.actualTotal, 4),
      actualTransitionTotal: round(calc.totals.actualTransitionTotal, 4),
      varianceTotal: round(calc.totals.varianceTotal, 4),
      firstSwitch: calc.totals.firstSwitch ? formatDateTimeFull(calc.totals.firstSwitch) : null,
      lastNextSwitch: calc.totals.lastNextSwitch ? formatDateTimeFull(calc.totals.lastNextSwitch) : null,
    },
    settlementRange: {
      start: formatDateTimeFull(calc.settlementStart),
      end: formatDateTimeFull(calc.settlementEnd),
    },
    schedule: {
      monthStartMode: payload.schedule.monthStartMode,
      monthStartGradeId: payload.schedule.monthStartGradeId,
      inheritedGradeId: payload.inheritedGradeId,
    },
    summary: {
      problemCount: calc.problemCount,
      errorCount: calc.errorCount,
      warningCount: calc.warningCount,
      incompleteCount: calc.incompleteCount,
    },
    issues: calc.issues.map((i) => ({ rowIndex: i.rowIndex + 1, type: i.type, severity: i.severity, title: i.title, message: i.message })),
    calendar: getMonthStats(year, month, settings),
  }
}

function printCalcHuman(payload: ReturnType<typeof buildPayload>): void {
  const { device, year, month, calc, settings } = payload
  console.log(`装置：${device.name}（${device.id}）  月份：${year}-${String(month).padStart(2, '0')}`)
  console.log(`月度结算区间：${formatDateTimeFull(calc.settlementStart)} 至 ${formatDateTimeFull(calc.settlementEnd)}`)
  const inheritedName = payload.inheritedGradeName
  console.log(
    `月初牌号：${payload.schedule.monthStartMode === 'inherit' ? `沿用上月最后一个切入牌号${inheritedName ? `（${inheritedName}）` : ''}` : '自定义月初牌号'}`,
  )
  console.log(
    `工作时段：${formatWorkPeriods(settings.workPeriods)}  常规工作日：${settings.workDays.join(',')}`,
  )
  console.log('')
  console.log('序号 | 切入时间 | 切出时间 | 生产牌号 | 计划产量 | 过渡料 | 负荷 | 理论生产时长 | 理论下次切换 | 检查')
  for (const row of calc.rows) {
    console.log(
      [
        row.index + 1,
        row.isMonthStart ? '月初' : row.startDate ? formatDateTimeFull(row.startDate) : '—',
        row.endTime && row.endDate ? formatDateTimeFull(row.endDate) : row.isMonthEnd ? '月末' : '—',
        row.gradeName || '—',
        row.plannedQty ?? '—',
        row.transitionQty != null ? round(row.transitionQty, 2) : '—',
        row.load ?? '—',
        row.durationHours != null ? `${round(row.durationHours, 2)}h/${round(row.durationHours / 24, 2)}天` : '—',
        row.nextSwitch ? formatDateTimeFull(row.nextSwitch) : '—',
        row.issues.length ? row.issues.map((i) => i.title).join('/') : '正常',
      ].join(' | '),
    )
  }
  console.log('')
  console.log(
    `排程合计：计划产量 ${formatNumber(calc.totals.plannedTotal)} t，过渡料 ${formatNumber(calc.totals.transitionTotal)} t，总时长 ${round(calc.totals.durationHoursTotal, 2)} h，理论完成 ${formatDateTimeFull(calc.totals.lastNextSwitch)}`,
  )
  console.log(
    `实际核算：总产量 ${round(calc.totals.actualTotal, 2)} t，总过渡料 ${round(calc.totals.actualTransitionTotal, 2)} t（计划 ${round(calc.totals.actualPlannedTotal, 2)} t）`,
  )
  console.log(`检查：问题 ${calc.problemCount} 项（冲突 ${calc.errorCount} / 提醒 ${calc.warningCount}），待完善 ${calc.incompleteCount} 行`)
  for (const issue of calc.issues) {
    const issueText = issue.type === 'incomplete' ? issue.message : `${issue.title}：${issue.message}`
    console.log(`  - 第${issue.rowIndex + 1}行 [${issue.severity}] ${issueText}`)
  }
  const kindLabel: Record<string, string> = { opening: '月初时段', switch: '生产时段', closing: '月末时段' }
  for (const row of calc.actualRows) {
    const transition = row.transitionQty != null ? `，过渡料 ${round(row.transitionQty, 2)} t` : ''
    const plan =
      row.plannedQty != null
        ? `，计划 ${row.plannedQty} t，差异 ${round(row.variance, 2)} t（${row.completionRate != null ? `${((row.completionRate - 1) * 100).toFixed(2)}%` : '—'}）`
        : ''
    console.log(
      `  实际 ${kindLabel[row.kind] ?? ''} ${formatDateTimeFull(row.start)} ~ ${formatDateTimeFull(row.end)} ${row.gradeName || '—'}：${round(row.runtimeHours, 2)} h × ${row.load} t/h = ${round(row.actualQty, 2)} t${transition}${plan}`,
    )
  }
}

function printHelp(): void {
  console.log(`排产计算器 CLI v${APP_VERSION}

用法：npm run cli -- <命令> [选项]    或    npx tsx cli/index.ts <命令> [选项]
通用选项：--data <文件>（默认 %APPDATA%\\ScheduleCalc\\data.json）  --json（机器可读输出）

命令：
  path                                                     显示数据文件路径
  calc --device <装置> [--month YYYY-MM]                   计算排程、检查问题与实际产量
  export-xlsx --device <装置> --month YYYY-MM --out <文件> 导出排程计算 XLSX
  devices list|add|remove                                  add: --name [--code --note]；remove: --device
  grades list|add|remove                                   add: --name --device <所属装置> [--load --note]；remove: --grade
  transitions list|add|remove                              add: --from --to --mode hours|qty --value [--note]；remove: --id 或 --from --to
  negative list|add|remove                                 add: --from --to [--reason]；remove: --id 或 --from --to
  settings get|set                                         set: --work-periods "08:00-12:00,13:00-17:00" --work-days 1,2,3,4,5 --theme light|dark|system
  rows set --device <装置> --month YYYY-MM --file <json>   用 JSON 替换某装置某月排程行
  export-json --out <文件>                                 导出数据备份
  import-json --in <文件>                                  导入数据备份（保留同步设置）
  reset-demo                                               恢复内置示例数据（保留同步设置）
  sync-envelope --out <文件> [--account --sync-code]       生成云端同步数据包（不含同步密码）

rows.json 示例：
  [
    { "endTime": "2027-01-05T15:00", "grade": "示例牌号A" },
    { "endTime": "2027-01-08T09:00", "grade": "示例牌号B", "plannedQty": 1800 },
    { "endTime": "2027-01-10T14:00", "grade": "示例牌号C", "plannedQty": 1600, "transitionQty": 70, "transitionManual": true },
    { "endTime": null, "grade": "示例牌号D" }
  ]
  每行表示一个生产时段：endTime 为切出时间，最后一行留空表示生产至月末；第一行 grade/outGrade 指定月初牌号；
  后续行 grade/inGrade 为本时段生产牌号；未填 load 时取生产牌号默认负荷。
  切出时间需在月度结算区间（上月最后一天 06:00 至本月最后一天 06:00）内，且每行切出时间需晚于切入时间；相邻时段生产牌号不能相同。
  rows set 后该月排程的月初牌号来源设为自定义。
`)
}

function parseRows(
  data: AppData,
  raw: unknown,
  year: number,
  month: number,
): { rows: ScheduleRow[]; monthStartGradeId: string | null } {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('rows 文件应为非空数组')
  const rows: ScheduleRow[] = []
  let monthStartGradeId: string | null = null
  const toNum = (value: unknown): number | null => {
    if (value == null || value === '') return null
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  raw.forEach((item, index) => {
    if (typeof item !== 'object' || item == null) throw new Error(`rows 第 ${index + 1} 项不是对象`)
    const src = item as Record<string, unknown>
    const row = createBlankRow()
    const endTime = typeof src.endTime === 'string' ? src.endTime.trim() : ''
    row.endTime = endTime || null
    if (index === 0) {
      const startGrade = typeof src.grade === 'string' ? src.grade : typeof src.outGrade === 'string' ? src.outGrade : ''
      if (startGrade.trim()) monthStartGradeId = resolveGrade(data, startGrade).id
    } else {
      const gradeText = typeof src.grade === 'string' ? src.grade : typeof src.inGrade === 'string' ? src.inGrade : ''
      if (gradeText.trim()) row.gradeId = resolveGrade(data, gradeText).id
    }
    row.plannedQty = toNum(src.plannedQty)
    if (src.transitionManual === true) {
      row.transitionManual = true
      row.transitionQty = toNum(src.transitionQty)
    }
    row.load = toNum(src.load)
    if (row.load == null) {
      const gradeId = index === 0 ? monthStartGradeId : row.gradeId
      if (gradeId) row.load = data.grades.find((g) => g.id === gradeId)?.defaultLoad ?? null
    }
    rows.push(row)
  })
  rows.forEach((row, index) => {
    if (index === 0) return
    const prevGrade = index === 1 ? monthStartGradeId : (rows[index - 1]?.gradeId ?? null)
    if (prevGrade && row.gradeId && prevGrade === row.gradeId) {
      throw new Error(`rows 第 ${index + 1} 行生产牌号不能与上一时段相同`)
    }
  })
  const range = getSettlementRange(year, month)
  rows.forEach((row, index) => {
    const isLast = index === rows.length - 1
    const start = index === 0 ? range.start : parseLocalDateTime(rows[index - 1]?.endTime)
    if (!start) throw new Error(`rows 第 ${index + 1} 行缺少切入时间（上一行切出时间）`)
    if (!row.endTime) {
      if (isLast) return
      throw new Error(`rows 第 ${index + 1} 行缺少切出时间（仅最后一行可留空表示生产至月末）`)
    }
    const end = parseLocalDateTime(row.endTime)
    if (!end) throw new Error(`rows 第 ${index + 1} 行切出时间格式不正确：${row.endTime}`)
    if (end.getTime() < range.start.getTime() || end.getTime() > range.end.getTime()) {
      throw new Error(
        `rows 第 ${index + 1} 行切出时间超出月度结算区间（${formatDateTimeFull(range.start)} 至 ${formatDateTimeFull(range.end)}）`,
      )
    }
    if (end.getTime() <= start.getTime()) {
      throw new Error(`rows 第 ${index + 1} 行切出时间需晚于切入时间（${formatDateTimeFull(start)}）`)
    }
  })
  return { rows, monthStartGradeId }
}

async function main(): Promise<void> {
  const { positional, flags } = parseArgs(process.argv.slice(2))
  const json = has(flags, 'json')
  const command = positional[0]
  if (!command || has(flags, 'help') || command === 'help') {
    printHelp()
    return
  }

  const file = dataFilePath(flags)
  if (command === 'path') {
    console.log(json ? JSON.stringify({ dataFile: file }, null, 2) : file)
    return
  }

  const store = await loadStore(file)
  const data = store.data
  const defaultMonth = toMonthKey(store.ui.year, store.ui.month)

  if (command === 'calc') {
    const deviceRef = str(flags, 'device')
    if (!deviceRef) throw new Error('calc 需要 --device <装置名称或ID>')
    const payload = buildPayload(data, deviceRef, str(flags, 'month', defaultMonth))
    if (json) console.log(JSON.stringify(calcJson(payload), null, 2))
    else printCalcHuman(payload)
    return
  }

  if (command === 'export-xlsx') {
    const deviceRef = str(flags, 'device')
    const out = str(flags, 'out')
    if (!deviceRef) throw new Error('export-xlsx 需要 --device <装置名称或ID>')
    if (!out) throw new Error('export-xlsx 需要 --out <输出文件路径>')
    const device = resolveDevice(data, deviceRef)
    const { year, month } = parseMonth(str(flags, 'month', defaultMonth))
    const bytes = await buildWorkbookBuffer(data, device.id, year, month)
    const target = path.resolve(out)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, Buffer.from(bytes))
    console.log(json ? JSON.stringify({ ok: true, file: target, fileName: defaultExportFileName(device.name, year, month) }, null, 2) : `已导出：${target}`)
    return
  }

  if (command === 'devices') {
    const action = positional[1] || 'list'
    if (action === 'list') {
      if (json) console.log(JSON.stringify(data.devices, null, 2))
      else data.devices.forEach((d) => console.log(`${d.id} | ${d.name} | ${d.code || '—'} | ${d.note || ''}`))
      return
    }
    if (action === 'add') {
      const name = str(flags, 'name').trim()
      if (!name) throw new Error('devices add 需要 --name <装置名称>')
      if (data.devices.some((d) => normalizeText(d.name) === normalizeText(name))) throw new Error(`装置「${name}」已存在`)
      const device: Device = { id: newId('dev'), name, code: str(flags, 'code'), note: str(flags, 'note') }
      data.devices.push(device)
      touch(store)
      await saveStore(file, store)
      console.log(json ? JSON.stringify(device, null, 2) : `已新增装置：${device.id} | ${device.name}`)
      return
    }
    if (action === 'remove') {
      const device = resolveDevice(data, str(flags, 'device'))
      if (data.devices.length <= 1) throw new Error('至少保留一个装置')
      const gradeCount = data.grades.filter((g) => g.deviceId === device.id).length
      if (gradeCount > 0) throw new Error(`装置「${device.name}」下还有 ${gradeCount} 个牌号，请先调整或删除牌号`)
      data.devices = data.devices.filter((d) => d.id !== device.id)
      for (const key of Object.keys(data.schedules)) if (key.startsWith(`${device.id}::`)) delete data.schedules[key]
      if (store.ui.deviceId === device.id) {
        store.ui.deviceId = data.devices[0].id
        ensureSchedule(data, store.ui.deviceId, store.ui.year, store.ui.month)
      }
      touch(store)
      await saveStore(file, store)
      console.log(json ? JSON.stringify({ ok: true, removed: device.id }, null, 2) : `已删除装置：${device.name}`)
      return
    }
    throw new Error('devices 支持 list / add / remove')
  }

  if (command === 'grades') {
    const action = positional[1] || 'list'
    if (action === 'list') {
      if (json) console.log(JSON.stringify(data.grades, null, 2))
      else data.grades.forEach((g) => console.log(`${g.id} | ${g.name} | 所属装置 ${resolveDevice(data, g.deviceId).name} | 默认负荷 ${g.defaultLoad ?? '未设置'} | ${g.note || ''}`))
      return
    }
    if (action === 'add') {
      const name = str(flags, 'name').trim()
      if (!name) throw new Error('grades add 需要 --name <牌号名称>')
      const deviceRef = str(flags, 'device')
      const device = deviceRef ? resolveDevice(data, deviceRef) : data.devices.find((d) => d.id === store.ui.deviceId) ?? data.devices[0]
      if (data.grades.some((g) => g.deviceId === device.id && normalizeText(g.name) === normalizeText(name))) {
        throw new Error(`装置「${device.name}」下已存在牌号「${name}」`)
      }
      const load = numFlag(flags, 'load')
      if (load != null && load <= 0) throw new Error('--load 需大于 0')
      const grade: Grade = { id: newId('grade'), name, deviceId: device.id, defaultLoad: load, note: str(flags, 'note') }
      data.grades.push(grade)
      touch(store)
      await saveStore(file, store)
      console.log(json ? JSON.stringify(grade, null, 2) : `已新增牌号：${grade.id} | ${grade.name}`)
      return
    }
    if (action === 'remove') {
      const grade = resolveGrade(data, str(flags, 'grade'))
      const used =
        data.transitions.some((r) => r.fromGradeId === grade.id || r.toGradeId === grade.id) ||
        data.negativeList.some((r) => r.fromGradeId === grade.id || r.toGradeId === grade.id) ||
        Object.values(data.schedules).some(
          (s) => s.monthStartGradeId === grade.id || s.rows.some((r) => r.gradeId === grade.id),
        )
      if (used) throw new Error(`牌号「${grade.name}」已被规则或排程引用，无法删除`)
      data.grades = data.grades.filter((g) => g.id !== grade.id)
      touch(store)
      await saveStore(file, store)
      console.log(json ? JSON.stringify({ ok: true, removed: grade.id }, null, 2) : `已删除牌号：${grade.name}`)
      return
    }
    throw new Error('grades 支持 list / add / remove')
  }

  if (command === 'transitions') {
    const action = positional[1] || 'list'
    if (action === 'list') {
      if (json) console.log(JSON.stringify(data.transitions, null, 2))
      else
        data.transitions.forEach((r) =>
          console.log(
            `${r.id} | ${resolveGrade(data, r.fromGradeId).name} → ${resolveGrade(data, r.toGradeId).name} | ${r.mode === 'hours' ? '按时间折算' : '固定料量'} ${r.value}${r.mode === 'hours' ? ' h' : ' t'} | ${r.note || ''}`,
          ),
        )
      return
    }
    if (action === 'add') {
      const from = resolveGrade(data, str(flags, 'from'))
      const to = resolveGrade(data, str(flags, 'to'))
      if (from.id === to.id) throw new Error('切出与切入牌号不能相同')
      if (from.deviceId !== to.deviceId) throw new Error('切出牌号与切入牌号必须属于同一装置')
      if (data.transitions.some((r) => r.fromGradeId === from.id && r.toGradeId === to.id)) throw new Error('该切换组合已存在规则')
      const mode = str(flags, 'mode', 'qty')
      if (mode !== 'hours' && mode !== 'qty') throw new Error('--mode 需为 hours 或 qty')
      const value = numFlag(flags, 'value')
      if (value == null || value < 0) throw new Error('--value 需为不小于 0 的数字')
      if (mode === 'hours' && value <= 0) throw new Error('按时间折算的 --value 需大于 0')
      const rule: TransitionRule = { id: newId('tr'), fromGradeId: from.id, toGradeId: to.id, mode: mode as TransitionMode, value, note: str(flags, 'note') }
      data.transitions.push(rule)
      touch(store)
      await saveStore(file, store)
      console.log(json ? JSON.stringify(rule, null, 2) : `已新增切换规则：${from.name} → ${to.name}`)
      return
    }
    if (action === 'remove') {
      const id = str(flags, 'id')
      let target = id ? data.transitions.find((r) => r.id === id) : undefined
      if (!target && has(flags, 'from') && has(flags, 'to')) {
        const from = resolveGrade(data, str(flags, 'from'))
        const to = resolveGrade(data, str(flags, 'to'))
        target = data.transitions.find((r) => r.fromGradeId === from.id && r.toGradeId === to.id)
      }
      if (!target) throw new Error('未找到切换规则（使用 --id 或 --from --to）')
      data.transitions = data.transitions.filter((r) => r.id !== target!.id)
      touch(store)
      await saveStore(file, store)
      console.log(json ? JSON.stringify({ ok: true, removed: target.id }, null, 2) : '已删除切换规则')
      return
    }
    throw new Error('transitions 支持 list / add / remove')
  }

  if (command === 'negative') {
    const action = positional[1] || 'list'
    if (action === 'list') {
      if (json) console.log(JSON.stringify(data.negativeList, null, 2))
      else data.negativeList.forEach((r) => console.log(`${r.id} | ${resolveGrade(data, r.fromGradeId).name} → ${resolveGrade(data, r.toGradeId).name} | ${r.reason || '—'}`))
      return
    }
    if (action === 'add') {
      const from = resolveGrade(data, str(flags, 'from'))
      const to = resolveGrade(data, str(flags, 'to'))
      if (from.id === to.id) throw new Error('切出与切入牌号不能相同')
      if (from.deviceId !== to.deviceId) throw new Error('切出牌号与切入牌号必须属于同一装置')
      if (data.negativeList.some((r) => r.fromGradeId === from.id && r.toGradeId === to.id)) throw new Error('该顺序已在负面清单中')
      const rule = { id: newId('neg'), fromGradeId: from.id, toGradeId: to.id, reason: str(flags, 'reason') }
      data.negativeList.push(rule)
      touch(store)
      await saveStore(file, store)
      console.log(json ? JSON.stringify(rule, null, 2) : `已新增负面清单规则：${from.name} → ${to.name}`)
      return
    }
    if (action === 'remove') {
      const id = str(flags, 'id')
      let target = id ? data.negativeList.find((r) => r.id === id) : undefined
      if (!target && has(flags, 'from') && has(flags, 'to')) {
        const from = resolveGrade(data, str(flags, 'from'))
        const to = resolveGrade(data, str(flags, 'to'))
        target = data.negativeList.find((r) => r.fromGradeId === from.id && r.toGradeId === to.id)
      }
      if (!target) throw new Error('未找到负面清单规则（使用 --id 或 --from --to）')
      data.negativeList = data.negativeList.filter((r) => r.id !== target!.id)
      touch(store)
      await saveStore(file, store)
      console.log(json ? JSON.stringify({ ok: true, removed: target.id }, null, 2) : '已删除负面清单规则')
      return
    }
    throw new Error('negative 支持 list / add / remove')
  }

  if (command === 'settings') {
    const action = positional[1] || 'get'
    if (action === 'get') {
      console.log(JSON.stringify(data.settings, null, 2))
      return
    }
    if (action === 'set') {
      const next: Settings = { ...data.settings, workPeriods: data.settings.workPeriods.map((p) => ({ ...p })) }
      if (has(flags, 'work-periods')) {
        const rawPeriods = str(flags, 'work-periods')
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
        if (rawPeriods.length < 1 || rawPeriods.length > 4) throw new Error('--work-periods 需为 1-4 个时段，例如 "08:00-12:00,13:00-17:00"')
        next.workPeriods = rawPeriods.map((item) => {
          const match = item.match(/^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/)
          if (!match) throw new Error(`工作时段格式应为 HH:mm-HH:mm：${item}`)
          return { start: match[1].padStart(5, '0'), end: match[2].padStart(5, '0') }
        })
      } else if (has(flags, 'work-start') || has(flags, 'work-end')) {
        const base = data.settings.workPeriods[0] ?? { start: '08:00', end: '17:00' }
        next.workPeriods = [{ start: str(flags, 'work-start', base.start), end: str(flags, 'work-end', base.end) }]
      }
      const parsedPeriods = next.workPeriods.map((period, index) => {
        const start = parseTimeToMinutes(period.start)
        const end = parseTimeToMinutes(period.end)
        if (start == null || end == null) throw new Error(`第 ${index + 1} 个工作时段格式应为 HH:mm`)
        if (start >= end) throw new Error(`第 ${index + 1} 个工作时段的下班时间需晚于上班时间`)
        return { index, start, end }
      })
      const sorted = [...parsedPeriods].sort((a, b) => a.start - b.start)
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].start < sorted[i - 1].end) throw new Error(`工作时段不能重叠：第 ${sorted[i - 1].index + 1} 段与第 ${sorted[i].index + 1} 段`)
      }
      next.workPeriods = parsedPeriods.map((period) => ({ start: minutesToTime(period.start), end: minutesToTime(period.end) }))
      if (has(flags, 'work-days')) {
        const days = str(flags, 'work-days')
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7)
        if (days.length === 0) throw new Error('--work-days 需为 1-7 的逗号分隔数字，例如 1,2,3,4,5')
        next.workDays = Array.from(new Set(days)).sort((a, b) => a - b)
      }
      if (has(flags, 'theme')) {
        const value = str(flags, 'theme')
        if (value !== 'light' && value !== 'dark' && value !== 'system') throw new Error('--theme 需为 light、dark 或 system')
        next.theme = value as ThemeMode
      }
      data.settings = next
      touch(store)
      await saveStore(file, store)
      console.log(JSON.stringify(data.settings, null, 2))
      return
    }
    throw new Error('settings 支持 get / set')
  }

  if (command === 'rows') {
    if (positional[1] !== 'set') throw new Error('rows 支持 set --device <装置> --month YYYY-MM --file <rows.json>')
    const device = resolveDevice(data, str(flags, 'device'))
    const { year, month } = parseMonth(str(flags, 'month', defaultMonth))
    const rowsFile = str(flags, 'file')
    if (!rowsFile) throw new Error('rows set 需要 --file <rows.json>')
    let raw: unknown
    try {
      raw = JSON.parse((await readFile(path.resolve(rowsFile), 'utf8')).replace(/^\uFEFF/, ''))
    } catch (error) {
      throw new Error(`读取 rows 文件失败：${(error as Error).message}`)
    }
    const parsed = parseRows(data, raw, year, month)
    const rows = parsed.rows
    const schedule = ensureSchedule(data, device.id, year, month)
    schedule.rows = rows
    schedule.monthStartMode = 'custom'
    if (parsed.monthStartGradeId) schedule.monthStartGradeId = parsed.monthStartGradeId
    touch(store, schedule)
    await saveStore(file, store)
    const payload = buildPayload(data, device.id, `${year}-${String(month).padStart(2, '0')}`)
    if (json) console.log(JSON.stringify(calcJson(payload), null, 2))
    else {
      console.log(`已更新 ${device.name} ${year}-${String(month).padStart(2, '0')} 排程（${rows.length} 行）`)
      printCalcHuman(payload)
    }
    return
  }

  if (command === 'export-json') {
    const out = str(flags, 'out')
    if (!out) throw new Error('export-json 需要 --out <文件>')
    const target = path.resolve(out)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, JSON.stringify(createBackupFile(data), null, 2), 'utf8')
    console.log(json ? JSON.stringify({ ok: true, file: target }, null, 2) : `已导出数据备份：${target}`)
    return
  }

  if (command === 'import-json') {
    const input = str(flags, 'in')
    if (!input) throw new Error('import-json 需要 --in <文件>')
    const parsed = parseImportPayload(await readFile(path.resolve(input), 'utf8'))
    parsed.data.sync = JSON.parse(JSON.stringify(data.sync))
    parsed.data.meta.updatedAt = toIsoNow()
    store.data = parsed.data
    if (!store.data.devices.some((d) => d.id === store.ui.deviceId)) store.ui.deviceId = store.data.devices[0].id
    ensureSchedule(store.data, store.ui.deviceId!, store.ui.year, store.ui.month)
    await saveStore(file, store)
    const summary = { ok: true, devices: store.data.devices.length, grades: store.data.grades.length, schedules: Object.keys(store.data.schedules).length }
    console.log(json ? JSON.stringify(summary, null, 2) : `已导入数据备份：${summary.devices} 个装置、${summary.grades} 个牌号、${summary.schedules} 份排程`)
    return
  }

  if (command === 'reset-demo') {
    const fresh = createSeedData()
    fresh.sync = JSON.parse(JSON.stringify(data.sync))
    store.data = fresh
    store.ui = { deviceId: SEED_DEVICE_ID, year: SEED_YEAR, month: SEED_MONTH }
    await saveStore(file, store)
    console.log(json ? JSON.stringify({ ok: true }, null, 2) : '已恢复内置示例数据（同步设置已保留）')
    return
  }

  if (command === 'sync-envelope') {
    const out = str(flags, 'out')
    if (!out) throw new Error('sync-envelope 需要 --out <文件>')
    const account = str(flags, 'account', data.sync.account)
    const syncCode = str(flags, 'sync-code', data.sync.syncCode)
    if (!account || !syncCode) throw new Error('缺少 APP 账号或同步识别码（--account / --sync-code）')
    const target = path.resolve(out)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, JSON.stringify(createSyncEnvelope(data, account, syncCode), null, 2), 'utf8')
    console.log(json ? JSON.stringify({ ok: true, file: target, remoteFileName: syncRemoteFileName(account) }, null, 2) : `已生成同步数据包：${target}`)
    return
  }

  throw new Error(`未知命令「${command}」。运行 --help 查看用法。`)
}

main().catch((error) => {
  console.error(`错误：${(error as Error).message || error}`)
  process.exitCode = 1
})
