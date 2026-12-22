import { calculateSchedule } from './calc'
import {
  addHours,
  floorToHour,
  formatLocalDateTime,
  parseLocalDateTime,
  parseTimeToMinutes,
  roundToMinute,
  toIsoNow,
} from './datetime'
import { createBlankRow, createSeedStore, SEED_MONTH, SEED_YEAR, SEED_DEVICE_ID } from './seed'
import type {
  AppData,
  BackupFile,
  Device,
  FolderConfig,
  Grade,
  LocalStore,
  MonthStartMode,
  NegativeRule,
  Schedule,
  ScheduleRow,
  Settings,
  SmbConfig,
  SyncEnvelope,
  SyncProvider,
  SyncSettings,
  TransitionRule,
  UiState,
  WebdavConfig,
  WorkPeriod,
} from './types'

export const APP_NAME = '排产计算器'
export const APP_VERSION = '1.2.0'
export const APP_DATA_FOLDER = 'ScheduleCalc'
export const DATA_FILE_NAME = 'data.json'
export const BACKUP_FORMAT = 'schedulecalc-backup'
export const SYNC_FORMAT = 'schedulecalc-sync'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>()
  const result: T[] = []
  for (const item of items) {
    if (!item.id || seen.has(item.id)) continue
    seen.add(item.id)
    result.push(item)
  }
  return result
}

function normalizeTimeString(value: unknown, fallback: string): string {
  const text = asString(value, fallback)
  return /^\d{1,2}:\d{2}$/.test(text) ? text.padStart(5, '0') : fallback
}

function normalizeDevice(raw: unknown, index: number): Device | null {
  if (!isRecord(raw)) return null
  const name = asString(raw.name).trim()
  if (!name) return null
  return {
    id: asString(raw.id).trim() || `dev-imported-${index + 1}`,
    name,
    code: asString(raw.code).trim(),
    note: asString(raw.note).trim(),
  }
}

function normalizeGrade(raw: unknown, index: number, fallbackDeviceId: string, deviceIds: Set<string>): Grade | null {
  if (!isRecord(raw)) return null
  const name = asString(raw.name).trim()
  if (!name) return null
  const load = asNumber(raw.defaultLoad)
  const rawDeviceId = asString(raw.deviceId).trim()
  const deviceId = rawDeviceId && deviceIds.has(rawDeviceId) ? rawDeviceId : fallbackDeviceId
  return {
    id: asString(raw.id).trim() || `grade-imported-${index + 1}`,
    name,
    deviceId,
    defaultLoad: load != null && load > 0 ? load : null,
    note: asString(raw.note).trim(),
  }
}

function normalizeTransition(raw: unknown, index: number): TransitionRule | null {
  if (!isRecord(raw)) return null
  const fromGradeId = asString(raw.fromGradeId).trim()
  const toGradeId = asString(raw.toGradeId).trim()
  const value = asNumber(raw.value)
  if (!fromGradeId || !toGradeId || value == null || value < 0) return null
  const mode = raw.mode === 'hours' ? 'hours' : 'qty'
  return {
    id: asString(raw.id).trim() || `tr-imported-${index + 1}`,
    fromGradeId,
    toGradeId,
    mode,
    value,
    note: asString(raw.note).trim(),
  }
}

function normalizeNegative(raw: unknown, index: number): NegativeRule | null {
  if (!isRecord(raw)) return null
  const fromGradeId = asString(raw.fromGradeId).trim()
  const toGradeId = asString(raw.toGradeId).trim()
  if (!fromGradeId || !toGradeId) return null
  return {
    id: asString(raw.id).trim() || `neg-imported-${index + 1}`,
    fromGradeId,
    toGradeId,
    reason: asString(raw.reason).trim(),
  }
}

function normalizeRow(raw: unknown, index: number): ScheduleRow | null {
  if (!isRecord(raw)) return null
  const base = createBlankRow()
  return {
    id: asString(raw.id).trim() || `${base.id}-${index}`,
    endTime: typeof raw.endTime === 'string' && raw.endTime.trim() ? raw.endTime.trim() : null,
    gradeId: typeof raw.gradeId === 'string' && raw.gradeId.trim() ? raw.gradeId.trim() : null,
    plannedQty: asNumber(raw.plannedQty),
    transitionQty: asNumber(raw.transitionQty),
    transitionManual: asBoolean(raw.transitionManual, false),
    load: asNumber(raw.load),
  }
}

interface LegacySwitchRow {
  id: string
  switchTime: string | null
  outGradeId: string | null
  inGradeId: string | null
  plannedQty: number | null
  transitionQty: number | null
  transitionManual: boolean
  load: number | null
  timeManual: boolean
}

function normalizeLegacyRow(raw: unknown, index: number): LegacySwitchRow | null {
  if (!isRecord(raw)) return null
  const base = createBlankRow()
  return {
    id: asString(raw.id).trim() || `${base.id}-${index}`,
    switchTime: typeof raw.switchTime === 'string' && raw.switchTime.trim() ? raw.switchTime.trim() : null,
    outGradeId: typeof raw.outGradeId === 'string' && raw.outGradeId.trim() ? raw.outGradeId.trim() : null,
    inGradeId: typeof raw.inGradeId === 'string' && raw.inGradeId.trim() ? raw.inGradeId.trim() : null,
    plannedQty: asNumber(raw.plannedQty),
    transitionQty: asNumber(raw.transitionQty),
    transitionManual: asBoolean(raw.transitionManual, false),
    load: asNumber(raw.load),
    timeManual: raw.timeManual === false ? false : true,
  }
}

function legacyRowHasData(row: LegacySwitchRow): boolean {
  return (
    row.switchTime != null ||
    row.inGradeId != null ||
    row.outGradeId != null ||
    row.plannedQty != null ||
    row.transitionQty != null ||
    row.transitionManual ||
    row.load != null
  )
}

function normalizeWorkPeriods(rawPeriods: unknown, source: Record<string, unknown>): WorkPeriod[] {
  const result: WorkPeriod[] = []
  for (const item of asArray(rawPeriods)) {
    if (!isRecord(item)) continue
    const start = normalizeTimeString(item.start, '')
    const end = normalizeTimeString(item.end, '')
    if (!start || !end) continue
    const s = parseTimeToMinutes(start)
    const e = parseTimeToMinutes(end)
    if (s == null || e == null || s >= e) continue
    result.push({ start, end })
    if (result.length >= 4) break
  }
  if (result.length > 0) return result
  const legacyStart = normalizeTimeString(source.workStart, '08:00')
  const legacyEnd = normalizeTimeString(source.workEnd, '17:00')
  const s = parseTimeToMinutes(legacyStart)
  const e = parseTimeToMinutes(legacyEnd)
  if (s != null && e != null && s < e) return [{ start: legacyStart, end: legacyEnd }]
  return [{ start: '08:00', end: '17:00' }]
}

function normalizeSettings(raw: unknown): Settings {
  const source = isRecord(raw) ? raw : {}
  const workDaysRaw = asArray(source.workDays)
    .map((d) => Number(d))
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
  const workDays = Array.from(new Set(workDaysRaw)).sort((a, b) => a - b)
  const theme = source.theme === 'dark' || source.theme === 'system' ? source.theme : 'light'
  return {
    workPeriods: normalizeWorkPeriods(source.workPeriods, source),
    workDays: workDaysRaw.length > 0 ? workDays : [1, 2, 3, 4, 5],
    theme,
  }
}

function normalizeSync(raw: unknown): SyncSettings {
  const source = isRecord(raw) ? raw : {}
  const provider: SyncProvider = source.provider === 'smb' || source.provider === 'folder' ? source.provider : 'webdav'
  const webdavRaw = isRecord(source.webdav) ? source.webdav : {}
  const smbRaw = isRecord(source.smb) ? source.smb : {}
  const folderRaw = isRecord(source.folder) ? source.folder : {}
  const webdav: WebdavConfig = {
    url: asString(webdavRaw.url).trim(),
    username: asString(webdavRaw.username).trim(),
    password: asString(webdavRaw.password),
    remoteDir: asString(webdavRaw.remoteDir, 'ScheduleCalc').trim() || 'ScheduleCalc',
  }
  const smb: SmbConfig = {
    path: asString(smbRaw.path).trim(),
    username: asString(smbRaw.username).trim(),
    password: asString(smbRaw.password),
  }
  const folder: FolderConfig = { path: asString(folderRaw.path).trim() }
  return {
    provider,
    webdav,
    smb,
    folder,
    account: asString(source.account).trim(),
    syncCode: asString(source.syncCode),
    lastSyncAt: typeof source.lastSyncAt === 'string' && source.lastSyncAt ? source.lastSyncAt : null,
  }
}

function normalizeSchedules(
  raw: unknown,
  gradeById: Map<string, Grade>,
  transitions: TransitionRule[],
  legacyRounding: 'hour' | 'minute',
): Record<string, Schedule> {
  const result: Record<string, Schedule> = {}
  if (!isRecord(raw)) return result
  const transitionByPair = new Map(transitions.map((rule) => [`${rule.fromGradeId}>${rule.toGradeId}`, rule]))
  for (const [key, value] of Object.entries(raw)) {
    if (!isRecord(value)) continue
    const rawRows = asArray(value.rows)
    const legacyFormat = rawRows.some(
      (row) => isRecord(row) && ('switchTime' in row || 'inGradeId' in row || 'outGradeId' in row),
    )
    const monthStartMode: MonthStartMode = value.monthStartMode === 'inherit' ? 'inherit' : 'custom'
    const rawStartGradeId =
      typeof value.monthStartGradeId === 'string' && value.monthStartGradeId.trim()
        ? value.monthStartGradeId.trim()
        : null

    if (legacyFormat) {
      const legacyRows = rawRows
        .map((row, index) => normalizeLegacyRow(row, index))
        .filter((row): row is LegacySwitchRow => row != null)
      const meaningful = legacyRows.filter(legacyRowHasData)
      const legacyStartGradeId = legacyRows[0]?.outGradeId ?? null
      const monthStartGradeId = rawStartGradeId ?? legacyStartGradeId
      let monthStartLoad = asNumber(value.monthStartLoad)
      if (monthStartLoad == null && legacyRows[0]?.outGradeId) monthStartLoad = legacyRows[0]?.load ?? null
      if (monthStartLoad == null && monthStartGradeId) {
        monthStartLoad = gradeById.get(monthStartGradeId)?.defaultLoad ?? null
      }

      if (meaningful.length === 0) {
        const row = createBlankRow()
        row.load = monthStartLoad
        result[key] = {
          rows: [row],
          updatedAt: asString(value.updatedAt) || toIsoNow(),
          monthStartMode,
          monthStartGradeId,
        }
        continue
      }

      // 旧版负荷可能取切出牌号默认负荷，新规则取本时段生产牌号默认负荷
      const migratedLoads: (number | null)[] = []
      let prevOut = monthStartGradeId
      for (const oldRow of meaningful) {
        const outGrade = prevOut ? gradeById.get(prevOut) : undefined
        const inGrade = oldRow.inGradeId ? gradeById.get(oldRow.inGradeId) : undefined
        let load = oldRow.load
        if (inGrade?.defaultLoad != null) {
          if (load == null || (outGrade?.defaultLoad != null && load === outGrade.defaultLoad)) {
            load = inGrade.defaultLoad
          }
        }
        migratedLoads.push(load)
        prevOut = oldRow.inGradeId
      }

      // 旧版自动衔接时间迁移：对 timeManual=false 且未填切换时间的行，按上一行理论下次切换固化
      for (let i = 1; i < meaningful.length; i++) {
        const row = meaningful[i]
        if (row.timeManual === false && !row.switchTime) {
          const prev = meaningful[i - 1]
          if (prev.switchTime) {
            const prevStart = parseLocalDateTime(prev.switchTime)
            const prevOutId = i - 1 === 0 ? monthStartGradeId : (meaningful[i - 2]?.inGradeId ?? null)
            const prevInId = prev.inGradeId
            const load = migratedLoads[i - 1]
            const rule = prevOutId && prevInId ? transitionByPair.get(`${prevOutId}>${prevInId}`) : undefined
            let transitionQty: number | null = null
            if (prev.transitionManual) transitionQty = prev.transitionQty
            else if (rule) transitionQty = rule.mode === 'qty' ? rule.value : load != null ? rule.value * load : null
            if (prevStart && prev.plannedQty != null && transitionQty != null && load != null && load > 0) {
              const next = addHours(prevStart, (prev.plannedQty + transitionQty) / load)
              const rounded = legacyRounding === 'minute' ? roundToMinute(next) : floorToHour(next)
              row.switchTime = formatLocalDateTime(rounded)
            }
          }
        }
      }

      // 旧切换行 → 新生产时段行
      const rows: ScheduleRow[] = []
      const first = createBlankRow()
      first.endTime = meaningful[0]?.switchTime ?? null
      first.gradeId = null
      first.plannedQty = null
      first.transitionQty = null
      first.transitionManual = false
      first.load = monthStartLoad
      rows.push(first)
      meaningful.forEach((oldRow, j) => {
        const isLast = j === meaningful.length - 1
        const row = createBlankRow()
        row.endTime = isLast ? null : (meaningful[j + 1]?.switchTime ?? null)
        row.gradeId = oldRow.inGradeId ?? null
        row.plannedQty = oldRow.plannedQty ?? null
        row.transitionQty = oldRow.transitionQty ?? null
        row.transitionManual = oldRow.transitionManual === true
        row.load = migratedLoads[j]
        rows.push(row)
      })
      result[key] = {
        rows,
        updatedAt: asString(value.updatedAt) || toIsoNow(),
        monthStartMode,
        monthStartGradeId,
      }
      continue
    }

    const rows = rawRows
      .map((row, index) => normalizeRow(row, index))
      .filter((row): row is ScheduleRow => row != null)
    const safeRows = rows.length > 0 ? rows : [createBlankRow()]
    result[key] = {
      rows: safeRows,
      updatedAt: asString(value.updatedAt) || toIsoNow(),
      monthStartMode,
      monthStartGradeId: rawStartGradeId,
    }
  }
  return result
}

/** 排程记录最多保留的行数（跨装置、跨月份累计） */
export const MAX_SCHEDULE_ROWS = 2000

function rowHasData(row: ScheduleRow): boolean {
  return (
    row.endTime != null ||
    row.gradeId != null ||
    row.plannedQty != null ||
    row.transitionQty != null ||
    row.transitionManual ||
    row.load != null
  )
}

function rowSortDate(row: ScheduleRow, scheduleKeyValue: string): string {
  if (row.endTime) return row.endTime
  const match = scheduleKeyValue.match(/::(\d{4})-(\d{2})$/)
  return match ? `${match[1]}-${match[2]}-01T00:00` : ''
}

/** 超出上限时自动删除切出时间最早的排程行，并修复月初/切换关系 */
export function enforceScheduleRowLimit(data: AppData): number {
  const refs: { key: string; index: number; date: string }[] = []
  for (const [key, schedule] of Object.entries(data.schedules)) {
    schedule.rows.forEach((row, index) => {
      if (rowHasData(row)) refs.push({ key, index, date: rowSortDate(row, key) })
    })
  }
  if (refs.length <= MAX_SCHEDULE_ROWS) return 0
  refs.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key) || a.index - b.index)
  const remove = new Set<string>()
  const excess = refs.length - MAX_SCHEDULE_ROWS
  for (let i = 0; i < excess; i++) remove.add(`${refs[i].key}::${refs[i].index}`)
  let removed = 0
  for (const [key, schedule] of Object.entries(data.schedules)) {
    const rows = schedule.rows
    let leadingRemoved = false
    let prevRemoved = false
    const kept: ScheduleRow[] = []
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      if (remove.has(`${key}::${i}`)) {
        removed++
        if (kept.length === 0) leadingRemoved = true
        prevRemoved = true
        continue
      }
      if (kept.length === 0 && leadingRemoved) {
        // 首条（月初时段）被清理后，下一条生产牌号承接为月初牌号
        schedule.monthStartMode = 'custom'
        schedule.monthStartGradeId = row.gradeId ?? null
        row.gradeId = null
        row.plannedQty = null
        row.transitionQty = null
        row.transitionManual = false
      } else if (prevRemoved) {
        row.transitionQty = null
        row.transitionManual = false
      }
      prevRemoved = false
      kept.push(row)
    }
    if (kept.length === 0) {
      delete data.schedules[key]
    } else if (!kept.some(rowHasData)) {
      schedule.rows = [createBlankRow()]
    } else {
      schedule.rows = kept
    }
  }
  return removed
}
export function normalizeAppData(raw: unknown): AppData {
  if (!isRecord(raw)) {
    throw new Error('数据格式不正确：应为 JSON 对象')
  }
  const devices = uniqueById(
    asArray(raw.devices)
      .map((item, index) => normalizeDevice(item, index))
      .filter((item): item is Device => item != null),
  )
  if (devices.length === 0) throw new Error('数据校验失败：至少需要一个有效装置')
  const deviceIds = new Set(devices.map((device) => device.id))
  const grades = uniqueById(
    asArray(raw.grades)
      .map((item, index) => normalizeGrade(item, index, devices[0].id, deviceIds))
      .filter((item): item is Grade => item != null),
  )
  if (grades.length === 0) throw new Error('数据校验失败：至少需要一个有效牌号')

  const transitions = uniqueById(
    asArray(raw.transitions)
      .map((item, index) => normalizeTransition(item, index))
      .filter((item): item is TransitionRule => item != null),
  )
  const negativeList = uniqueById(
    asArray(raw.negativeList)
      .map((item, index) => normalizeNegative(item, index))
      .filter((item): item is NegativeRule => item != null),
  )
  const metaRaw = isRecord(raw.meta) ? raw.meta : {}
  const settingsRaw = isRecord(raw.settings) ? raw.settings : {}
  const legacyRounding: 'hour' | 'minute' = settingsRaw.autoFillRounding === 'minute' ? 'minute' : 'hour'
  const data: AppData = {
    schemaVersion: 1,
    meta: {
      updatedAt: asString(metaRaw.updatedAt) || toIsoNow(),
    },
    devices,
    grades,
    transitions,
    negativeList,
    schedules: normalizeSchedules(
      raw.schedules,
      new Map(grades.map((grade) => [grade.id, grade])),
      transitions,
      legacyRounding,
    ),
    settings: normalizeSettings(raw.settings),
    sync: normalizeSync(raw.sync),
  }
  enforceScheduleRowLimit(data)
  return data
}
function normalizeUi(raw: unknown, data: AppData): UiState {
  const source = isRecord(raw) ? raw : {}
  const deviceId = asString(source.deviceId)
  const hasDevice = data.devices.some((device) => device.id === deviceId)
  const yearRaw = asNumber(source.year)
  const monthRaw = asNumber(source.month)
  const now = new Date()
  return {
    deviceId: hasDevice ? deviceId : data.devices[0].id,
    year: yearRaw != null && yearRaw >= 2000 && yearRaw <= 2100 ? Math.trunc(yearRaw) : now.getFullYear(),
    month: monthRaw != null && monthRaw >= 1 && monthRaw <= 12 ? Math.trunc(monthRaw) : now.getMonth() + 1,
  }
}

export function normalizeLocalStore(raw: unknown): LocalStore {
  if (!isRecord(raw)) throw new Error('本机数据文件格式不正确')
  // 兼容直接传入 AppData 的情况
  if (Array.isArray(raw.devices) && Array.isArray(raw.grades)) {
    const data = normalizeAppData(raw)
    return {
      schemaVersion: 1,
      data,
      ui: { deviceId: data.devices[0].id, year: SEED_YEAR, month: SEED_MONTH },
    }
  }
  const data = normalizeAppData(raw.data)
  return {
    schemaVersion: 1,
    data,
    ui: normalizeUi(raw.ui, data),
  }
}

export function loadSeedStore(): LocalStore {
  const seed = createSeedStore()
  return seed
}

export function defaultUiFor(data: AppData, preferred?: Partial<UiState>): UiState {
  const deviceId =
    preferred?.deviceId && data.devices.some((device) => device.id === preferred.deviceId)
      ? preferred.deviceId
      : (data.devices.find((device) => device.id === SEED_DEVICE_ID)?.id ?? data.devices[0].id)
  return {
    deviceId,
    year: preferred?.year ?? SEED_YEAR,
    month: preferred?.month ?? SEED_MONTH,
  }
}

/** 深拷贝并移除同步凭据，供备份、云端同步与导入导出使用 */
export function sanitizeForTransfer(data: AppData): AppData {
  const clone = JSON.parse(JSON.stringify(data)) as AppData
  clone.sync = {
    ...clone.sync,
    syncCode: '',
    webdav: { ...clone.sync.webdav, password: '' },
    smb: { ...clone.sync.smb, password: '' },
  }
  return clone
}

export function createBackupFile(data: AppData, exportedAt: string = toIsoNow()): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: 1,
    exportedAt,
    appVersion: APP_VERSION,
    data: sanitizeForTransfer(data),
  }
}

export interface ParsedImport {
  data: AppData
  exportedAt: string | null
  source: 'backup' | 'sync' | 'raw'
}

export function parseImportPayload(input: string | unknown): ParsedImport {
  let parsed: unknown = input
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input.replace(/^\uFEFF/, ''))
    } catch {
      throw new Error('导入失败：文件不是有效的 JSON')
    }
  }
  if (!isRecord(parsed)) throw new Error('导入失败：文件内容格式不正确')
  if (parsed.format === BACKUP_FORMAT) {
    return {
      data: normalizeAppData(parsed.data),
      exportedAt: asString(parsed.exportedAt) || null,
      source: 'backup',
    }
  }
  if (parsed.format === SYNC_FORMAT) {
    return {
      data: normalizeAppData(parsed.data),
      exportedAt: asString(parsed.updatedAt) || null,
      source: 'sync',
    }
  }
  if (Array.isArray(parsed.devices) && Array.isArray(parsed.grades)) {
    return { data: normalizeAppData(parsed), exportedAt: null, source: 'raw' }
  }
  throw new Error('导入失败：未识别的数据文件格式（需要排产计算器备份或同步数据）')
}

export function createSyncEnvelope(data: AppData, account: string, syncCode: string): SyncEnvelope {
  return {
    format: SYNC_FORMAT,
    version: 1,
    account,
    syncCode,
    updatedAt: data.meta.updatedAt,
    appVersion: APP_VERSION,
    data: sanitizeForTransfer(data),
  }
}

export function parseSyncEnvelope(input: string | unknown): SyncEnvelope {
  let parsed: unknown = input
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input.replace(/^\uFEFF/, ''))
    } catch {
      throw new Error('云端数据不是有效的 JSON')
    }
  }
  if (!isRecord(parsed) || parsed.format !== SYNC_FORMAT) {
    throw new Error('云端文件不是排产计算器同步数据')
  }
  return {
    format: SYNC_FORMAT,
    version: 1,
    account: asString(parsed.account).trim(),
    syncCode: asString(parsed.syncCode),
    updatedAt: asString(parsed.updatedAt) || toIsoNow(),
    appVersion: asString(parsed.appVersion),
    data: normalizeAppData(parsed.data),
  }
}

export function assertSyncEnvelopeMatches(envelope: SyncEnvelope, account: string, syncCode: string): void {
  if (envelope.account !== account.trim()) {
    throw new Error(`APP 账号不匹配：云端数据属于账号「${envelope.account || '未命名'}」，当前账号为「${account.trim()}」`)
  }
  if (envelope.syncCode !== syncCode) {
    throw new Error('同步识别码不匹配：请核对 APP 账号与同步识别码，或更换 APP 账号')
  }
}

export function syncRemoteFileName(account: string): string {
  const safe = account.trim().replace(/[\\/:*?"<>|\s]+/g, '_') || 'default'
  return `ScheduleCalc_${safe}.json`
}

export function countFilledRows(store: LocalStore): number {
  return Object.values(store.data.schedules).reduce(
    (sum, schedule) =>
      sum +
      schedule.rows.filter(
        (row) =>
          row.endTime != null ||
          row.gradeId != null ||
          row.plannedQty != null ||
          row.transitionQty != null ||
          row.transitionManual ||
          row.load != null,
      ).length,
    0,
  )
}
