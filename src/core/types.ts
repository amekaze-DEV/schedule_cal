export type ThemeMode = 'light' | 'dark' | 'system'
export type TransitionMode = 'hours' | 'qty'
export type SyncProvider = 'webdav' | 'smb' | 'folder'
/** 第一条排程月初牌号来源：沿用上月牌号 / 自定义月初生产牌号 */
export type MonthStartMode = 'inherit' | 'custom'

export interface WorkPeriod {
  start: string
  end: string
}

export interface Device {
  id: string
  name: string
  code: string
  note: string
}

export interface Grade {
  id: string
  name: string
  /** 所属装置；排程时仅显示当前装置下的牌号 */
  deviceId: string
  defaultLoad: number | null
  note: string
}

export interface TransitionRule {
  id: string
  fromGradeId: string
  toGradeId: string
  mode: TransitionMode
  value: number
  note: string
}

export interface NegativeRule {
  id: string
  fromGradeId: string
  toGradeId: string
  reason: string
}

/**
 * 一行排程表示一个生产时段：
 * 切入时间 = 第一行为月初 / 后续行为上一行切出时间；
 * 切出时间为本时段结束时间，最后一行留空表示生产至月末。
 */
export interface ScheduleRow {
  id: string
  /** 切出时间，格式 YYYY-MM-DDTHH:mm；最后一行留空表示生产至月末 */
  endTime: string | null
  /** 生产牌号；第一行固定使用月初牌号，此字段忽略 */
  gradeId: string | null
  plannedQty: number | null
  /** 仅 transitionManual=true 时使用；自动时由上一行牌号→本行牌号切换规则推导 */
  transitionQty: number | null
  transitionManual: boolean
  /** 负荷（t/h），默认取生产牌号默认负荷，可手动修改 */
  load: number | null
}

export interface Schedule {
  rows: ScheduleRow[]
  updatedAt: string
  /** 第一行（月初时段）牌号来源：沿用上月最后一个切入牌号 / 自定义 */
  monthStartMode: MonthStartMode
  /** 第一行（月初时段）牌号 ID（沿用模式下保存最近一次同步结果） */
  monthStartGradeId: string | null
}

export interface Settings {
  /** 1-4 个工作时段，支持午休等多段设置 */
  workPeriods: WorkPeriod[]
  /** 1=周一 ... 7=周日 */
  workDays: number[]
  theme: ThemeMode
}

export interface WebdavConfig {
  url: string
  username: string
  password: string
  remoteDir: string
}

export interface SmbConfig {
  path: string
  username: string
  password: string
}

export interface FolderConfig {
  path: string
}

export interface SyncSettings {
  provider: SyncProvider
  webdav: WebdavConfig
  smb: SmbConfig
  folder: FolderConfig
  /** 仅用于定位与核对云端数据，不做安全认证 */
  account: string
  syncCode: string
  lastSyncAt: string | null
}

export interface AppData {
  schemaVersion: 1
  meta: {
    updatedAt: string
  }
  devices: Device[]
  grades: Grade[]
  transitions: TransitionRule[]
  negativeList: NegativeRule[]
  schedules: Record<string, Schedule>
  settings: Settings
  sync: SyncSettings
}

export interface UiState {
  deviceId: string | null
  year: number
  month: number
}

export interface LocalStore {
  schemaVersion: 1
  data: AppData
  ui: UiState
}

export interface BackupFile {
  format: 'schedulecalc-backup'
  version: 1
  exportedAt: string
  appVersion: string
  data: AppData
}

export interface SyncEnvelope {
  format: 'schedulecalc-sync'
  version: 1
  account: string
  syncCode: string
  updatedAt: string
  appVersion: string
  data: AppData
}

export type IssueType =
  | 'negative'
  | 'non_workday'
  | 'non_workhours'
  | 'incomplete'
  | 'same_grade'
  | 'time_reversed'
  | 'out_of_range'

export type IssueSeverity = 'error' | 'warning' | 'info'

export interface RowIssue {
  id: string
  rowIndex: number
  type: IssueType
  severity: IssueSeverity
  title: string
  message: string
}

export type RowStatus = 'ok' | 'warning' | 'error' | 'incomplete'

export interface RowCalc {
  index: number
  raw: ScheduleRow
  /** 本时段生产牌号 */
  grade: Grade | null
  gradeId: string | null
  gradeName: string
  /** 上一时段生产牌号（用于切换规则；第一行为空） */
  prevGradeId: string | null
  /** 切入时间（第一行为月初，其余为上一行切出时间） */
  startDate: Date | null
  /** 切出时间（最后一行按月末结算终点） */
  endDate: Date | null
  /** 切出时间字符串；最后一行恒为 null（月末） */
  endTime: string | null
  transitionQty: number | null
  /** 按切换规则预设的切入过渡料量（t），用于“恢复预设”按钮 */
  transitionPresetQty: number | null
  transitionSource: 'auto-hours' | 'auto-qty' | 'manual' | 'none'
  transitionHint: string
  hasTransitionRule: boolean
  load: number | null
  plannedQty: number | null
  durationHours: number | null
  nextSwitch: Date | null
  nextSwitchTime: string | null
  weekday: number | null
  weekdayText: string
  isWorkday: boolean | null
  isWorkHour: boolean | null
  dayKind: DayKind | null
  dayLabel: string
  complete: boolean
  /** 第一行（月初时段） */
  isMonthStart: boolean
  /** 最后一行（月末时段，生产至月末） */
  isMonthEnd: boolean
  missingFields: string[]
  issues: RowIssue[]
  status: RowStatus
}

export interface MonthStartCalc {
  /** 月初时间（上月最后一天 06:00） */
  switchDate: Date
  mode: MonthStartMode
  inherited: boolean
  gradeId: string | null
  grade: Grade | null
  name: string
  /** 月初牌号负荷（t/h） */
  load: number | null
  missingFields: string[]
  complete: boolean
}

export type ActualRowKind = 'opening' | 'switch' | 'closing'

export interface ActualRow {
  id: string
  kind: ActualRowKind
  /** 对应排程行索引 */
  rowIndex: number
  /** 是否月初时段 */
  isMonthStart: boolean
  /** 是否月末时段 */
  isMonthEnd: boolean
  /** 最后一行切出时间留空，按月末自动计算 */
  endAutoMonth: boolean
  /** 该生产时段起始时间（切入时间） */
  start: Date
  /** 该生产时段结束时间（切出时间；月末行为月末结算终点） */
  end: Date
  /** 实际生产时长（小时） */
  runtimeHours: number
  /** 生产牌号 */
  gradeName: string
  /** 生产负荷（t/h） */
  load: number
  /** 实际产量（t） */
  actualQty: number
  /** 预计过渡料（t） */
  transitionQty: number | null
  /** 计划产量（t）；月初时段与月末时段为空 */
  plannedQty: number | null
  /** 差异（t）= 实际产量 − 计划产量 */
  variance: number | null
  completionRate: number | null
}

export type DayKind = 'holiday' | 'makeup' | 'weekend' | 'workday'

export interface DayInfo {
  date: Date
  dateKey: string
  year: number
  month: number
  day: number
  weekday: number
  weekdayText: string
  isWorkday: boolean
  kind: DayKind
  /** 官方节假日或调休说明，如“春节”“春节调休” */
  label: string | null
  yearCovered: boolean
  lunarDay: string
  lunarFull: string
  lunarLabel: string
  solarTerm: string
  festivals: string[]
  holidayName: string | null
}

export interface CalendarCell {
  date: Date | null
  dateKey: string | null
  day: number | null
  inMonth: boolean
  info: DayInfo | null
  isToday: boolean
}

export interface MonthStats {
  totalDays: number
  workdays: number
  restDays: number
  holidays: number
  makeupWorkdays: number
  yearCovered: boolean
}

export interface ScheduleTotals {
  rowCount: number
  completeRows: number
  plannedTotal: number
  transitionTotal: number
  durationHoursTotal: number
  switchCount: number
  actualPlannedTotal: number
  actualTotal: number
  actualTransitionTotal: number
  varianceTotal: number
  firstSwitch: Date | null
  lastNextSwitch: Date | null
}

export interface CalcResult {
  rows: RowCalc[]
  monthStart: MonthStartCalc
  totals: ScheduleTotals
  issues: RowIssue[]
  actualRows: ActualRow[]
  settlementStart: Date
  settlementEnd: Date
  problemCount: number
  incompleteCount: number
  errorCount: number
  warningCount: number
}