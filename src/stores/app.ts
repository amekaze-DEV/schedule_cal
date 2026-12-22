import { defineStore } from 'pinia'
import { calculateSchedule } from '@/core/calc'
import {
  formatDateTimeFull,
  getSettlementRange,
  minutesToTime,
  pad2,
  parseLocalDateTime,
  parseTimeToMinutes,
  shiftMonth,
  toIsoNow,
  toMonthKey,
} from '@/core/datetime'
import { getMonthStats } from '@/core/holidays'
import { newId, normalizeText, scheduleKey } from '@/core/keys'
import { resolveInheritedMonthStartGradeId, resolveMonthEndGradeId } from '@/core/schedule'
import { createBlankRow, createSeedData, createSeedStore, SEED_DEVICE_ID, SEED_MONTH, SEED_YEAR } from '@/core/seed'
import {
  APP_VERSION,
  createBackupFile,
  createSyncEnvelope,
  enforceScheduleRowLimit,
  normalizeAppData,
  normalizeLocalStore,
  parseImportPayload,
  sanitizeForTransfer,
  syncRemoteFileName,
} from '@/core/storage'
import type {
  AppData,
  Device,
  Grade,
  LocalStore,
  MonthStartMode,
  MonthStats,
  NegativeRule,
  RowCalc,
  Schedule,
  ScheduleRow,
  Settings,
  SyncEnvelope,
  SyncSettings,
  ThemeMode,
  TransitionMode,
  TransitionRule,
  UiState,
  WorkPeriod,
} from '@/core/types'
import {
  chooseLocalFolder,
  getAppVersion,
  getDataPathLabel,
  loadRawStore,
  openDataDirectory,
  readJsonFile,
  saveJsonFile,
  saveRawStore,
  saveXlsxFile,
  setTitleBarTheme,
  syncPull,
  syncPush,
  syncSmart,
  syncTest,
  type SimpleResult,
  type SyncConfigPayload,
} from '@/services/bridge'
import { autoSyncHolidays, loadHolidayCache } from '@/services/holiday-sync'

let persistTimer: ReturnType<typeof setTimeout> | null = null
let themeListenerBound = false
let unloadListenerBound = false

export interface DeviceInput {
  name: string
  code: string
  note: string
}

export interface GradeInput {
  name: string
  deviceId: string
  defaultLoad: number | null
  note: string
}

export interface TransitionInput {
  fromGradeId: string
  toGradeId: string
  mode: TransitionMode
  value: number
  note: string
}

export interface NegativeInput {
  fromGradeId: string
  toGradeId: string
  reason: string
}

export interface ImportPreview {
  ok: boolean
  error?: string
  filePath?: string
  data?: AppData
  exportedAt?: string | null
  source?: 'backup' | 'sync' | 'raw'
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function assertUniqueName(
  items: { id: string; name: string }[],
  name: string,
  excludeId: string | null,
  label: string,
): void {
  const target = normalizeText(name)
  const duplicate = items.find((item) => item.id !== excludeId && normalizeText(item.name) === target)
  if (duplicate) throw new Error(`${label}「${name}」已存在，请使用其他名称`)
}

function assertFinitePositive(value: number | null | undefined, label: string): number {
  if (value == null || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${label}需为大于 0 的数字`)
  }
  return value
}

export const useAppStore = defineStore('app', {
  state: () => ({
    store: createSeedStore() as LocalStore,
    ready: false,
    loadError: '',
    saving: false,
    savedAt: null as string | null,
    storagePath: '',
    appVersion: APP_VERSION,
    exporting: false,
    syncing: false,
    systemDark: false,
    toast: {
      show: false,
      text: '',
      color: 'success' as 'success' | 'error' | 'info' | 'warning',
    },
  }),

  getters: {
    data: (state): AppData => state.store.data,
    ui: (state): UiState => state.store.ui,
    settings(): Settings {
      return this.data.settings
    },
    devices(): Device[] {
      return this.data.devices
    },
    grades(): Grade[] {
      return this.data.grades
    },
    deviceGrades(): Grade[] {
      const deviceId = this.currentDevice?.id
      return this.data.grades.filter((grade) => grade.deviceId === deviceId)
    },
    transitions(): TransitionRule[] {
      return this.data.transitions
    },
    negativeList(): NegativeRule[] {
      return this.data.negativeList
    },
    currentDevice(): Device {
      return this.data.devices.find((device) => device.id === this.ui.deviceId) ?? this.data.devices[0]
    },
    currentMonthKey(): string {
      return toMonthKey(this.ui.year, this.ui.month)
    },
    currentScheduleKey(): string {
      return scheduleKey(this.currentDevice.id, this.ui.year, this.ui.month)
    },
    currentSchedule(): Schedule | null {
      return this.data.schedules[this.currentScheduleKey] ?? null
    },
    rawRows(): ScheduleRow[] {
      return this.currentSchedule?.rows ?? []
    },
    monthStartMode(): MonthStartMode {
      return this.currentSchedule?.monthStartMode ?? 'custom'
    },
    monthStartGradeId(): string | null {
      return this.currentSchedule?.monthStartGradeId ?? null
    },
    monthStartLoad(): number | null {
      return this.currentSchedule?.rows[0]?.load ?? null
    },
    inheritedMonthStartGradeId(): string | null {
      return resolveInheritedMonthStartGradeId(
        this.data.schedules,
        this.currentDevice.id,
        this.ui.year,
        this.ui.month,
      )
    },
    effectiveMonthStartGradeId(): string | null {
      return this.monthStartMode === 'inherit' ? this.inheritedMonthStartGradeId : this.monthStartGradeId
    },
    calc(): ReturnType<typeof calculateSchedule> {
      return calculateSchedule(this.rawRows, {
        year: this.ui.year,
        month: this.ui.month,
        monthStartMode: this.monthStartMode,
        inheritedGradeId: this.inheritedMonthStartGradeId,
        monthStartGradeId: this.monthStartGradeId,
        settings: this.settings,
        grades: this.grades,
        transitions: this.transitions,
        negativeList: this.negativeList,
      })
    },
    monthStats(): MonthStats {
      return getMonthStats(this.store.ui.year, this.store.ui.month, this.store.data.settings)
    },
    effectiveTheme(): 'light' | 'dark' {
      const mode = this.settings.theme
      if (mode === 'system') return this.systemDark ? 'dark' : 'light'
      return mode
    },
    syncPayload(): SyncConfigPayload {
      const sync = this.data.sync
      return {
        provider: sync.provider,
        webdav: { ...sync.webdav },
        smb: { ...sync.smb },
        folder: { ...sync.folder },
        account: sync.account,
        syncCode: sync.syncCode,
      }
    },
    syncReady(): boolean {
      return this.data.sync.account.trim().length > 0 && this.data.sync.syncCode.length > 0
    },
    remoteFileNamePreview(): string {
      return syncRemoteFileName(this.data.sync.account)
    },
    usedGradeIds(): Set<string> {
      const used = new Set<string>()
      for (const rule of this.transitions) {
        used.add(rule.fromGradeId)
        used.add(rule.toGradeId)
      }
      for (const rule of this.negativeList) {
        used.add(rule.fromGradeId)
        used.add(rule.toGradeId)
      }
      for (const schedule of Object.values(this.data.schedules)) {
        if (schedule.monthStartGradeId) used.add(schedule.monthStartGradeId)
        for (const row of schedule.rows) {
          if (row.gradeId) used.add(row.gradeId)
        }
      }
      return used
    },
    gradeUsageCount(): Record<string, number> {
      const counts: Record<string, number> = {}
      for (const rule of this.transitions) {
        counts[rule.fromGradeId] = (counts[rule.fromGradeId] ?? 0) + 1
        counts[rule.toGradeId] = (counts[rule.toGradeId] ?? 0) + 1
      }
      for (const rule of this.negativeList) {
        counts[rule.fromGradeId] = (counts[rule.fromGradeId] ?? 0) + 1
        counts[rule.toGradeId] = (counts[rule.toGradeId] ?? 0) + 1
      }
      for (const schedule of Object.values(this.data.schedules)) {
        if (schedule.monthStartGradeId) {
          counts[schedule.monthStartGradeId] = (counts[schedule.monthStartGradeId] ?? 0) + 1
        }
        for (const row of schedule.rows) {
          if (row.gradeId) counts[row.gradeId] = (counts[row.gradeId] ?? 0) + 1
        }
      }
      return counts
    },
    dataStats(): { devices: number; grades: number; transitions: number; negatives: number; schedules: number; rows: number } {
      let schedules = 0
      let rows = 0
      for (const schedule of Object.values(this.data.schedules)) {
        const filled = schedule.rows.filter(
          (row) =>
            row.endTime != null ||
            row.gradeId != null ||
            row.plannedQty != null ||
            row.transitionQty != null ||
            row.transitionManual ||
            row.load != null,
        )
        if (filled.length > 0) {
          schedules++
          rows += filled.length
        }
      }
      return {
        devices: this.devices.length,
        grades: this.grades.length,
        transitions: this.transitions.length,
        negatives: this.negativeList.length,
        schedules,
        rows,
      }
    },
  },

  actions: {
    async init(): Promise<void> {
      // 先读取本地节假日缓存，保证首屏即使用最近一次自动同步的数据
      await loadHolidayCache()
      if (typeof window !== 'undefined' && window.matchMedia) {
        this.systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
        if (!themeListenerBound) {
          themeListenerBound = true
          const media = window.matchMedia('(prefers-color-scheme: dark)')
          media.addEventListener('change', (event) => {
            this.systemDark = event.matches
            this.applyTheme()
          })
        }
      }
      if (!unloadListenerBound && typeof window !== 'undefined') {
        unloadListenerBound = true
        window.addEventListener('beforeunload', () => {
          if (persistTimer) {
            clearTimeout(persistTimer)
            persistTimer = null
          }
          void this.persistNow()
        })
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') void this.persistNow()
        })
      }

      try {
        const raw = await loadRawStore()
        if (raw == null) {
          this.store = createSeedStore()
        } else {
          this.store = normalizeLocalStore(raw)
        }
      } catch (error) {
        this.loadError = (error as Error).message || '读取本机数据失败，已载入示例数据'
        this.store = createSeedStore()
      }

      this.ensureCurrentSchedule()
      try {
        this.storagePath = await getDataPathLabel()
        this.appVersion = await getAppVersion()
      } catch {
        // 忽略桥接信息读取失败
      }
      this.ready = true
      this.applyTheme()
      // 每次启动立即落盘一次，确保旧版单文件数据自动迁移拆分为 data.json / schedules.json
      await this.persistNow()
      void this.refreshHolidays()
    },

    /** 后台自动同步法定节假日数据，失败时静默回退到内置数据与农历推算 */
    async refreshHolidays(): Promise<void> {
      const summary = await autoSyncHolidays()
      if (summary.added.length > 0) {
        this.notify(`节假日安排已自动更新：${summary.added.map((year) => `${year} 年`).join('、')}`, 'info')
      }
    },

    applyTheme(): void {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.theme = this.effectiveTheme
        document.documentElement.style.colorScheme = this.effectiveTheme
      }
      void setTitleBarTheme(this.effectiveTheme)
    },

    notify(text: string, color: 'success' | 'error' | 'info' | 'warning' = 'success'): void {
      this.toast = { show: true, text, color }
    },

    hideToast(): void {
      this.toast.show = false
    },

    queuePersist(): void {
      if (!this.ready) return
      if (persistTimer) clearTimeout(persistTimer)
      persistTimer = setTimeout(() => {
        persistTimer = null
        void this.persistNow()
      }, 160)
    },

    async persistNow(): Promise<void> {
      if (!this.ready && !this.loadError) return
      this.saving = true
      try {
        const snapshot: LocalStore = {
          schemaVersion: 1,
          data: clone(this.store.data),
          ui: clone(this.store.ui),
        }
        await saveRawStore(snapshot)
        this.savedAt = toIsoNow()
      } catch (error) {
        this.notify(`保存失败：${(error as Error).message || '无法写入本机数据'}`, 'error')
      } finally {
        this.saving = false
      }
    },

    markChanged(schedule?: Schedule): void {
      const now = toIsoNow()
      this.store.data.meta.updatedAt = now
      if (schedule) {
        schedule.updatedAt = now
        const entry = Object.entries(this.data.schedules).find(([, item]) => item === schedule)
        if (entry) {
          const key = entry[0]
          const sep = key.lastIndexOf('::')
          if (sep > 0) {
            const deviceId = key.slice(0, sep)
            const parts = key.slice(sep + 2).split('-')
            const year = Number(parts[0])
            const month = Number(parts[1])
            if (Number.isFinite(year) && Number.isFinite(month)) {
              this.syncInheritedNextMonths(deviceId, year, month)
            }
          }
        }
      }
      const removed = enforceScheduleRowLimit(this.store.data)
      if (removed > 0) this.notify(`已自动清理 ${removed} 条日期最早的排程记录`, 'info')
      this.queuePersist()
    },

    /** 本月末牌号变化后，同步后续“沿用上月牌号”月份的月初牌号与负荷 */
    syncInheritedNextMonths(deviceId: string, year: number, month: number): void {
      let cursorYear = year
      let cursorMonth = month
      for (let step = 0; step < 24; step++) {
        const next = shiftMonth(cursorYear, cursorMonth, 1)
        const nextSchedule = this.data.schedules[scheduleKey(deviceId, next.year, next.month)]
        if (!nextSchedule || nextSchedule.monthStartMode !== 'inherit') break
        const inherited = resolveMonthEndGradeId(this.data.schedules, deviceId, cursorYear, cursorMonth)
        if (nextSchedule.monthStartGradeId !== inherited) {
          nextSchedule.monthStartGradeId = inherited
          const first = nextSchedule.rows[0]
          if (first) first.load = this.loadForGrade(inherited)
          nextSchedule.updatedAt = toIsoNow()
        }
        cursorYear = next.year
        cursorMonth = next.month
      }
    },

    /** 新建空白排程：上月有月末牌号时默认沿用上月牌号 */
    createFreshSchedule(): Schedule {
      const inherited = this.inheritedMonthStartGradeId
      const row = createBlankRow()
      const mode: MonthStartMode = inherited ? 'inherit' : 'custom'
      row.load = this.loadForGrade(inherited)
      return {
        rows: [row],
        updatedAt: toIsoNow(),
        monthStartMode: mode,
        monthStartGradeId: inherited,
      }
    },

    /** 清空排程行但保留月初牌号配置 */
    resetSwitchRows(schedule: Schedule): void {
      const effectiveStart = schedule.monthStartMode === 'inherit' ? this.inheritedMonthStartGradeId : schedule.monthStartGradeId
      const row = createBlankRow()
      row.load = this.loadForGrade(effectiveStart)
      schedule.rows = [row]
    },

    ensureCurrentSchedule(): Schedule {
      const key = this.currentScheduleKey
      let schedule = this.data.schedules[key]
      if (!schedule || !Array.isArray(schedule.rows) || schedule.rows.length === 0) {
        schedule = this.createFreshSchedule()
        this.data.schedules[key] = schedule
        this.queuePersist()
      }
      return schedule
    },

    // ---------- 上下文切换 ----------
    setDevice(deviceId: string): void {
      if (!this.data.devices.some((device) => device.id === deviceId)) return
      this.store.ui.deviceId = deviceId
      this.ensureCurrentSchedule()
      this.queuePersist()
    },

    setMonth(year: number, month: number): void {
      const normalized = shiftMonth(year, month, 0)
      this.store.ui.year = normalized.year
      this.store.ui.month = normalized.month
      this.ensureCurrentSchedule()
      this.queuePersist()
    },

    shiftMonth(delta: number): void {
      const next = shiftMonth(this.ui.year, this.ui.month, delta)
      this.setMonth(next.year, next.month)
    },

    goToday(): void {
      const now = new Date()
      this.setMonth(now.getFullYear(), now.getMonth() + 1)
    },

    goNextMonth(): void {
      const now = new Date()
      const next = shiftMonth(now.getFullYear(), now.getMonth() + 1, 1)
      this.setMonth(next.year, next.month)
    },

    loadForGrade(gradeId: string | null): number | null {
      if (!gradeId) return null
      const grade = this.data.grades.find((item) => item.id === gradeId)
      return grade?.defaultLoad ?? null
    },

    // ---------- 排程行编辑 ----------
    addRow(): number {
      const schedule = this.ensureCurrentSchedule()
      const row = createBlankRow()
      schedule.rows.push(row)
      this.markChanged(schedule)
      return schedule.rows.length - 1
    },

    removeRow(index: number): void {
      const schedule = this.ensureCurrentSchedule()
      const rows = schedule.rows
      if (index < 0 || index >= rows.length) return
      if (rows.length <= 1) {
        this.resetSwitchRows(schedule)
        this.markChanged(schedule)
        return
      }
      if (index === 0) {
        rows.shift()
        const newFirst = rows[0]
        // 删除第一条（月初时段）后，下一条生产牌号承接为月初牌号
        schedule.monthStartMode = 'custom'
        schedule.monthStartGradeId = newFirst?.gradeId ?? null
        if (newFirst) {
          newFirst.gradeId = null
          newFirst.plannedQty = null
          newFirst.transitionQty = null
          newFirst.transitionManual = false
        }
      } else {
        rows.splice(index, 1)
        const nextRow = rows[index]
        if (nextRow) {
          nextRow.transitionManual = false
          nextRow.transitionQty = null
        }
      }
      this.markChanged(schedule)
    },

    clearSchedule(): void {
      const schedule = this.ensureCurrentSchedule()
      this.resetSwitchRows(schedule)
      this.markChanged(schedule)
    },

    setMonthStartMode(mode: MonthStartMode): void {
      const schedule = this.ensureCurrentSchedule()
      schedule.monthStartMode = mode
      if (mode === 'inherit') {
        const inherited = this.inheritedMonthStartGradeId
        schedule.monthStartGradeId = inherited
      }
      const first = schedule.rows[0]
      if (first) {
        first.load = this.loadForGrade(
          schedule.monthStartMode === 'inherit' ? this.inheritedMonthStartGradeId : schedule.monthStartGradeId,
        )
      }
      const second = schedule.rows[1]
      if (second) {
        second.transitionManual = false
        second.transitionQty = null
      }
      this.markChanged(schedule)
    },

    setMonthStartGrade(gradeId: string | null): void {
      const schedule = this.ensureCurrentSchedule()
      if (schedule.monthStartMode === 'inherit') {
        throw new Error('当前为沿用上月牌号，请先切换为自定义月初牌号')
      }
      if (gradeId) {
        const grade = this.data.grades.find((item) => item.id === gradeId)
        if (!grade || grade.deviceId !== this.currentDevice.id) {
          throw new Error('所选月初牌号不属于当前装置')
        }
      }
      schedule.monthStartGradeId = gradeId || null
      const first = schedule.rows[0]
      if (first) first.load = this.loadForGrade(schedule.monthStartGradeId)
      const second = schedule.rows[1]
      if (second) {
        second.transitionManual = false
        second.transitionQty = null
      }
      this.markChanged(schedule)
    },

    setRowEndTime(index: number, value: string | null): void {
      const schedule = this.ensureCurrentSchedule()
      const row = schedule.rows[index]
      if (!row) return
      if (value) {
        const date = parseLocalDateTime(value)
        if (!date) throw new Error('切出时间格式不正确')
        const range = getSettlementRange(this.ui.year, this.ui.month)
        if (date.getTime() < range.start.getTime() || date.getTime() > range.end.getTime()) {
          throw new Error(
            `切出时间需在月度结算区间 ${formatDateTimeFull(range.start)} 至 ${formatDateTimeFull(range.end)} 内`,
          )
        }
        const startDate = index === 0 ? range.start : parseLocalDateTime(schedule.rows[index - 1]?.endTime)
        if (startDate && date.getTime() <= startDate.getTime()) {
          throw new Error(`切出时间需晚于切入时间（${formatDateTimeFull(startDate)}）`)
        }
        const nextEnd = parseLocalDateTime(schedule.rows[index + 1]?.endTime)
        if (nextEnd && date.getTime() >= nextEnd.getTime()) {
          throw new Error(`切出时间需早于下一条切出时间（${formatDateTimeFull(nextEnd)}）`)
        }
      }
      row.endTime = value || null
      this.markChanged(schedule)
    },

    setRowGrade(index: number, gradeId: string | null): void {
      const schedule = this.ensureCurrentSchedule()
      const row = schedule.rows[index]
      if (!row) return
      if (index === 0) throw new Error('月初时段牌号请使用月初牌号开关选择')
      if (gradeId) {
        const grade = this.data.grades.find((item) => item.id === gradeId)
        if (!grade || grade.deviceId !== this.currentDevice.id) {
          throw new Error('所选生产牌号不属于当前装置')
        }
      }
      const prevGradeId =
        index === 1
          ? schedule.monthStartMode === 'inherit'
            ? this.inheritedMonthStartGradeId
            : schedule.monthStartGradeId
          : (schedule.rows[index - 1]?.gradeId ?? null)
      if (gradeId && gradeId === prevGradeId) {
        throw new Error('生产牌号不能与上一时段相同，请重新选择')
      }
      const nextRow = schedule.rows[index + 1]
      if (nextRow && gradeId && nextRow.gradeId === gradeId) {
        throw new Error('下一时段的生产牌号不能与本行相同')
      }
      row.gradeId = gradeId || null
      row.load = this.loadForGrade(row.gradeId)
      row.transitionManual = false
      row.transitionQty = null
      if (nextRow) {
        nextRow.transitionManual = false
        nextRow.transitionQty = null
      }
      this.markChanged(schedule)
    },

    setRowPlan(index: number, value: number | null): void {
      const schedule = this.ensureCurrentSchedule()
      const row = schedule.rows[index]
      if (!row) return
      row.plannedQty = value
      this.markChanged(schedule)
    },

    setRowLoad(index: number, value: number | null): void {
      const schedule = this.ensureCurrentSchedule()
      const row = schedule.rows[index]
      if (!row) return
      row.load = value
      this.markChanged(schedule)
    },

    setRowTransition(index: number, value: number | null): void {
      const schedule = this.ensureCurrentSchedule()
      const row = schedule.rows[index]
      if (!row || index === 0) return
      row.transitionManual = true
      row.transitionQty = value
      this.markChanged(schedule)
    },

    resetRowTransitionAuto(index: number): void {
      const schedule = this.ensureCurrentSchedule()
      const row = schedule.rows[index]
      if (!row || index === 0) return
      row.transitionManual = false
      row.transitionQty = null
      this.markChanged(schedule)
    },

    // ---------- 装置管理 ----------
    addDevice(input: DeviceInput): Device {
      const name = input.name.trim()
      if (!name) throw new Error('请填写装置名称')
      assertUniqueName(this.data.devices, name, null, '装置')
      const device: Device = {
        id: newId('dev'),
        name,
        code: input.code.trim(),
        note: input.note.trim(),
      }
      this.data.devices.push(device)
      this.markChanged()
      return device
    },

    updateDevice(id: string, input: DeviceInput): void {
      const device = this.data.devices.find((item) => item.id === id)
      if (!device) throw new Error('装置不存在')
      const name = input.name.trim()
      if (!name) throw new Error('请填写装置名称')
      assertUniqueName(this.data.devices, name, id, '装置')
      device.name = name
      device.code = input.code.trim()
      device.note = input.note.trim()
      this.markChanged()
    },

    removeDevice(id: string): void {
      if (this.data.devices.length <= 1) throw new Error('至少保留一个装置')
      const index = this.data.devices.findIndex((item) => item.id === id)
      if (index < 0) throw new Error('装置不存在')
      const gradeCount = this.data.grades.filter((grade) => grade.deviceId === id).length
      if (gradeCount > 0) {
        throw new Error(`该装置下还有 ${gradeCount} 个牌号，请先在牌号管理中调整所属装置或删除牌号`)
      }
      this.data.devices.splice(index, 1)
      for (const key of Object.keys(this.data.schedules)) {
        if (key.startsWith(`${id}::`)) delete this.data.schedules[key]
      }
      if (this.ui.deviceId === id) {
        this.store.ui.deviceId = this.data.devices[0].id
        this.ensureCurrentSchedule()
      }
      this.markChanged()
    },

    // ---------- 牌号管理 ----------
    addGrade(input: GradeInput): Grade {
      const name = input.name.trim()
      if (!name) throw new Error('请填写牌号名称')
      if (!this.data.devices.some((device) => device.id === input.deviceId)) throw new Error('请选择牌号所属装置')
      assertUniqueName(this.data.grades.filter((grade) => grade.deviceId === input.deviceId), name, null, '牌号')
      const defaultLoad = input.defaultLoad == null ? null : assertFinitePositive(input.defaultLoad, '默认负荷')
      const grade: Grade = {
        id: newId('grade'),
        name,
        deviceId: input.deviceId,
        defaultLoad,
        note: input.note.trim(),
      }
      this.data.grades.push(grade)
      this.markChanged()
      return grade
    },

    updateGrade(id: string, input: GradeInput): void {
      const grade = this.data.grades.find((item) => item.id === id)
      if (!grade) throw new Error('牌号不存在')
      const name = input.name.trim()
      if (!name) throw new Error('请填写牌号名称')
      const targetDeviceId = input.deviceId || grade.deviceId
      if (!this.data.devices.some((device) => device.id === targetDeviceId)) throw new Error('请选择牌号所属装置')
      if (targetDeviceId !== grade.deviceId && (this.gradeUsageCount[id] ?? 0) > 0) {
        throw new Error('该牌号已被切换规则、负面清单或排程引用，不能更换所属装置')
      }
      assertUniqueName(this.data.grades.filter((item) => item.deviceId === targetDeviceId), name, id, '牌号')
      const defaultLoad = input.defaultLoad == null ? null : assertFinitePositive(input.defaultLoad, '默认负荷')
      grade.name = name
      grade.deviceId = targetDeviceId
      grade.defaultLoad = defaultLoad
      grade.note = input.note.trim()
      this.markChanged()
    },

    removeGrade(id: string): void {
      const grade = this.data.grades.find((item) => item.id === id)
      if (!grade) throw new Error('牌号不存在')
      const usage = this.gradeUsageCount[id] ?? 0
      if (usage > 0) {
        throw new Error(`牌号「${grade.name}」已被 ${usage} 处切换规则、负面清单或排程引用，无法删除`)
      }
      const index = this.data.grades.findIndex((item) => item.id === id)
      this.data.grades.splice(index, 1)
      this.markChanged()
    },

    // ---------- 切换数据 ----------
    addTransition(input: TransitionInput): TransitionRule {
      this.validateTransition(input, null)
      const rule: TransitionRule = {
        id: newId('tr'),
        fromGradeId: input.fromGradeId,
        toGradeId: input.toGradeId,
        mode: input.mode,
        value: input.value,
        note: input.note.trim(),
      }
      this.data.transitions.push(rule)
      this.markChanged()
      return rule
    },

    updateTransition(id: string, input: TransitionInput): void {
      const rule = this.data.transitions.find((item) => item.id === id)
      if (!rule) throw new Error('切换规则不存在')
      this.validateTransition(input, id)
      rule.fromGradeId = input.fromGradeId
      rule.toGradeId = input.toGradeId
      rule.mode = input.mode
      rule.value = input.value
      rule.note = input.note.trim()
      this.markChanged()
    },

    validateTransition(input: TransitionInput, excludeId: string | null): void {
      if (!input.fromGradeId || !input.toGradeId) throw new Error('请选择切出牌号与切入牌号')
      if (input.fromGradeId === input.toGradeId) throw new Error('切出牌号与切入牌号不能相同')
      const fromGrade = this.data.grades.find((g) => g.id === input.fromGradeId)
      const toGrade = this.data.grades.find((g) => g.id === input.toGradeId)
      if (!fromGrade || !toGrade) {
        throw new Error('所选牌号不存在')
      }
      if (fromGrade.deviceId !== toGrade.deviceId) {
        throw new Error('切出牌号与切入牌号必须属于同一装置')
      }
      if (input.value == null || !Number.isFinite(input.value) || input.value < 0) {
        throw new Error('过渡料数值需为不小于 0 的数字')
      }
      if (input.mode === 'hours' && input.value <= 0) throw new Error('过渡时间需大于 0 小时')
      const duplicate = this.data.transitions.find(
        (item) =>
          item.id !== excludeId &&
          item.fromGradeId === input.fromGradeId &&
          item.toGradeId === input.toGradeId,
      )
      if (duplicate) throw new Error('该切出 → 切入组合的切换规则已存在，可直接编辑原规则')
    },

    removeTransition(id: string): void {
      const index = this.data.transitions.findIndex((item) => item.id === id)
      if (index < 0) return
      this.data.transitions.splice(index, 1)
      this.markChanged()
    },

    // ---------- 负面清单 ----------
    addNegative(input: NegativeInput): NegativeRule {
      this.validateNegative(input, null)
      const rule: NegativeRule = {
        id: newId('neg'),
        fromGradeId: input.fromGradeId,
        toGradeId: input.toGradeId,
        reason: input.reason.trim(),
      }
      this.data.negativeList.push(rule)
      this.markChanged()
      return rule
    },

    updateNegative(id: string, input: NegativeInput): void {
      const rule = this.data.negativeList.find((item) => item.id === id)
      if (!rule) throw new Error('负面清单规则不存在')
      this.validateNegative(input, id)
      rule.fromGradeId = input.fromGradeId
      rule.toGradeId = input.toGradeId
      rule.reason = input.reason.trim()
      this.markChanged()
    },

    validateNegative(input: NegativeInput, excludeId: string | null): void {
      if (!input.fromGradeId || !input.toGradeId) throw new Error('请选择切出牌号与切入牌号')
      if (input.fromGradeId === input.toGradeId) throw new Error('切出牌号与切入牌号不能相同')
      const fromGrade = this.data.grades.find((g) => g.id === input.fromGradeId)
      const toGrade = this.data.grades.find((g) => g.id === input.toGradeId)
      if (!fromGrade || !toGrade) throw new Error('所选牌号不存在')
      if (fromGrade.deviceId !== toGrade.deviceId) throw new Error('切出牌号与切入牌号必须属于同一装置')
      const duplicate = this.data.negativeList.find(
        (item) =>
          item.id !== excludeId &&
          item.fromGradeId === input.fromGradeId &&
          item.toGradeId === input.toGradeId,
      )
      if (duplicate) throw new Error('该排产顺序已在负面清单中，可直接编辑原规则')
    },

    removeNegative(id: string): void {
      const index = this.data.negativeList.findIndex((item) => item.id === id)
      if (index < 0) return
      this.data.negativeList.splice(index, 1)
      this.markChanged()
    },

    // ---------- 设置 ----------
    updateSettings(patch: Partial<Settings>): void {
      const current = this.settings
      const periods = (patch.workPeriods ?? current.workPeriods).map((period) => ({ start: period.start, end: period.end }))
      if (periods.length < 1) throw new Error('至少保留一个工作时段')
      if (periods.length > 4) throw new Error('最多设置 4 个工作时段')
      const parsed = periods.map((period, index) => {
        const start = parseTimeToMinutes(period.start)
        const end = parseTimeToMinutes(period.end)
        if (start == null || end == null) throw new Error(`第 ${index + 1} 个工作时段格式应为 HH:mm`)
        if (start >= end) throw new Error(`第 ${index + 1} 个工作时段的下班时间需晚于上班时间`)
        return { index, start, end }
      })
      const sorted = [...parsed].sort((a, b) => a.start - b.start)
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].start < sorted[i - 1].end) {
          throw new Error(`工作时段不能重叠：第 ${sorted[i - 1].index + 1} 段与第 ${sorted[i].index + 1} 段`)
        }
      }
      const next: Settings = {
        workPeriods: parsed.map((period) => ({ start: minutesToTime(period.start), end: minutesToTime(period.end) })),
        workDays: patch.workDays ? [...patch.workDays] : [...current.workDays],
        theme: (patch.theme ?? current.theme) as ThemeMode,
      }
      const days = Array.from(new Set(next.workDays.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))).sort(
        (a, b) => a - b,
      )
      if (days.length === 0) throw new Error('至少选择一个常规工作日')
      next.workDays = days
      this.data.settings = next
      this.applyTheme()
      this.markChanged()
    },

    updateSync(patch: Partial<SyncSettings>): void {
      const sync = this.data.sync
      if (patch.provider) sync.provider = patch.provider
      if (patch.account !== undefined) sync.account = patch.account
      if (patch.syncCode !== undefined) sync.syncCode = patch.syncCode
      if (patch.webdav) sync.webdav = { ...sync.webdav, ...patch.webdav }
      if (patch.smb) sync.smb = { ...sync.smb, ...patch.smb }
      if (patch.folder) sync.folder = { ...sync.folder, ...patch.folder }
      this.queuePersist()
    },

    async chooseSyncFolder(initialDir?: string): Promise<string | null> {
      const result = await chooseLocalFolder(initialDir)
      if (result.canceled || !result.path) {
        if (result.error) this.notify(result.error, 'info')
        return null
      }
      return result.path
    },

    // ---------- 同步 ----------
    async runSyncTest(): Promise<SimpleResult> {
      this.syncing = true
      try {
        return await syncTest(this.syncPayload)
      } finally {
        this.syncing = false
      }
    },

    async runSyncPush(): Promise<SimpleResult> {
      this.syncing = true
      try {
        const payload = this.syncPayload
        const envelope = createSyncEnvelope(this.data, payload.account, payload.syncCode)
        const result = await syncPush(payload, envelope)
        if (result.ok) {
          this.data.sync.lastSyncAt = toIsoNow()
          this.queuePersist()
        }
        return result
      } finally {
        this.syncing = false
      }
    },

    async runSyncPull(): Promise<SimpleResult> {
      this.syncing = true
      try {
        const payload = this.syncPayload
        return await syncPull(payload)
      } finally {
        this.syncing = false
      }
    },

    async runSyncSmart(): Promise<SimpleResult> {
      this.syncing = true
      try {
        const payload = this.syncPayload
        const localEnvelope = createSyncEnvelope(this.data, payload.account, payload.syncCode)
        const result = await syncSmart(payload, localEnvelope)
        if (result.ok && result.action !== 'pulled') {
          this.data.sync.lastSyncAt = toIsoNow()
          this.queuePersist()
        }
        return result
      } finally {
        this.syncing = false
      }
    },

    applyPulledData(raw: AppData): void {
      const normalized = normalizeAppData(clone(raw))
      const localSync = clone(this.store.data.sync)
      normalized.sync = { ...localSync, lastSyncAt: toIsoNow() }
      this.store.data = normalized
      if (!this.data.devices.some((device) => device.id === this.ui.deviceId)) {
        this.store.ui.deviceId = this.data.devices.find((d) => d.id === SEED_DEVICE_ID)?.id ?? this.data.devices[0].id
      }
      this.ensureCurrentSchedule()
      this.applyTheme()
      this.queuePersist()
    },

    applyImportedData(raw: AppData, bumpTimestamp = true): void {
      const normalized = normalizeAppData(clone(raw))
      const localSync = clone(this.store.data.sync)
      normalized.sync = localSync
      if (bumpTimestamp) normalized.meta.updatedAt = toIsoNow()
      this.store.data = normalized
      if (!this.data.devices.some((device) => device.id === this.ui.deviceId)) {
        this.store.ui.deviceId = this.data.devices[0].id
      }
      this.ensureCurrentSchedule()
      this.applyTheme()
      this.queuePersist()
    },

    async resetDemoData(): Promise<void> {
      const localSync = clone(this.store.data.sync)
      const fresh = createSeedData()
      fresh.sync = localSync
      this.store.data = fresh
      this.store.ui = { deviceId: SEED_DEVICE_ID, year: SEED_YEAR, month: SEED_MONTH }
      this.ensureCurrentSchedule()
      this.applyTheme()
      this.markChanged()
      await this.persistNow()
    },

    // ---------- 导入导出 ----------
    async exportXlsxCurrent(): Promise<SimpleResult> {
      this.exporting = true
      try {
        const { buildWorkbookBuffer, defaultExportFileName } = await import('@/core/xlsx')
        const bytes = await buildWorkbookBuffer(this.data, this.currentDevice.id, this.ui.year, this.ui.month)
        const fileName = defaultExportFileName(this.currentDevice.name, this.ui.year, this.ui.month)
        return await saveXlsxFile(fileName, bytes)
      } catch (error) {
        return { ok: false, error: (error as Error).message || '导出 XLSX 失败' }
      } finally {
        this.exporting = false
      }
    },

    async exportBackup(): Promise<SimpleResult> {
      try {
        const backup = createBackupFile(this.data)
        const now = new Date()
        const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}_${pad2(now.getHours())}${pad2(now.getMinutes())}`
        const fileName = `排产计算器_数据备份_${stamp}.json`
        return await saveJsonFile(fileName, JSON.stringify(backup, null, 2))
      } catch (error) {
        return { ok: false, error: (error as Error).message || '导出备份失败' }
      }
    },

    async readImportFile(): Promise<ImportPreview> {
      try {
        const picked = await readJsonFile()
        if (picked.canceled) return { ok: false }
        if (picked.error) return { ok: false, error: picked.error }
        const parsed = parseImportPayload(picked.content ?? '')
        return {
          ok: true,
          filePath: picked.filePath,
          data: parsed.data,
          exportedAt: parsed.exportedAt,
          source: parsed.source,
        }
      } catch (error) {
        return { ok: false, error: (error as Error).message || '导入失败' }
      }
    },

    async openDataFolder(): Promise<void> {
      const result = await openDataDirectory()
      if (!result.ok) this.notify(result.error || '无法打开数据目录', 'info')
    },

    // 供外部工具/调试使用
    exportTransferSnapshot(): AppData {
      return sanitizeForTransfer(this.data)
    },
  },
})

export type { RowCalc }
