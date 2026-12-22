<template>
  <div class="page settings-page">
    <header class="page-head">
      <div>
        <div class="eyebrow">Preferences</div>
        <h1 class="page-title">系统设置</h1>
      </div>
      <div class="page-head__actions">
        <span class="sc-chip sc-chip--info">v{{ store.appVersion }}</span>
      </div>
    </header>

    <div class="settings-grid">
      <div class="settings-col">
        <section class="md-card">
          <div class="md-card__header">
            <h2 class="md-card__title">工作时段</h2>
            <span class="setting-icon"><v-icon icon="mdi-clock-time-four-outline" size="20" /></span>
          </div>
          <div class="md-card__body">
            <div class="time-timeline">
              <div class="time-timeline__summary">
                <span>{{ periodsLabel }}</span>
                <b class="mono">{{ workHours }} h / 天</b>
              </div>
              <div class="time-timeline__track">
                <span v-for="seg in periodSegments" :key="seg.index" class="time-timeline__range" :style="{ left: seg.left + '%', width: seg.width + '%' }" />
              </div>
              <div class="time-timeline__ticks"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
            </div>

            <div class="time-periods">
              <div v-for="(period, idx) in store.settings.workPeriods" :key="idx" class="time-period-row">
                <span class="time-period-index mono">{{ idx + 1 }}</span>
                <div class="time-field">
                  <span class="time-field__label">开始</span>
                  <TimePickerField class="time-field__input" :model-value="period.start" fallback="08:00" title="选择开始时间" @update:model-value="onPeriodChange(idx, 'start', $event)" />
                </div>
                <span class="time-dash">—</span>
                <div class="time-field">
                  <span class="time-field__label">结束</span>
                  <TimePickerField class="time-field__input" :model-value="period.end" fallback="17:00" title="选择结束时间" @update:model-value="onPeriodChange(idx, 'end', $event)" />
                </div>
                <button type="button" class="period-remove" :disabled="store.settings.workPeriods.length <= 1" title="删除该工作时段" @click="removePeriod(idx)">
                  <v-icon icon="mdi-close" size="16" />
                </button>
              </div>
            </div>

            <v-btn variant="tonal" color="primary" size="small" prepend-icon="mdi-plus" :disabled="store.settings.workPeriods.length >= 4" @click="addPeriod">
              增加工作时段（{{ store.settings.workPeriods.length }}/4）
            </v-btn>

            <div v-if="workError" class="form-dialog__error">
              <v-icon icon="mdi-alert-circle-outline" size="16" />
              <span>{{ workError }}</span>
            </div>
          </div>
        </section>

        <section class="md-card">
          <div class="md-card__header">
            <h2 class="md-card__title">常规工作日</h2>
            <span class="sc-chip sc-chip--primary">每周 {{ store.settings.workDays.length }} 天</span>
          </div>
          <div class="md-card__body">
            <div class="weekday-picker">
              <button v-for="day in weekdays" :key="day.value" type="button" class="weekday-btn" :class="{ 'is-active': store.settings.workDays.includes(day.value), 'is-weekend': day.value >= 6 }" @click="toggleWorkday(day.value)">
                <span class="weekday-btn__short">{{ day.short }}</span>
                <span class="weekday-btn__full">{{ day.label }}</span>
                <v-icon v-if="store.settings.workDays.includes(day.value)" icon="mdi-check" size="13" />
              </button>
            </div>
          </div>
        </section>
      </div>

      <div class="settings-col">
        <section class="md-card">
          <div class="md-card__header">
            <h2 class="md-card__title">外观</h2>
          </div>
          <div class="md-card__body">
            <div class="theme-picker">
              <button v-for="option in themeOptions" :key="option.value" type="button" class="theme-option" :class="{ 'is-active': store.settings.theme === option.value }" @click="setTheme(option.value)">
                <span class="theme-option__preview" :class="'theme-option__preview--' + option.value"><i /><i /><i /></span>
                <span class="theme-option__label"><v-icon :icon="option.icon" size="16" />{{ option.label }}</span>
              </button>
            </div>
          </div>
        </section>

        <section class="md-card">
          <div class="md-card__header">
            <h2 class="md-card__title">数据与存储</h2>
          </div>
          <div class="md-card__body">
            <div class="path-box">
              <span class="path-box__label">数据目录位置</span>
              <code class="path-box__value">{{ store.storagePath || '正在读取…' }}</code>
            </div>
            <div class="data-meta">
              <span>本机数据修改：{{ localUpdatedLabel }}</span>
              <span>{{ store.dataStats.devices }} 个装置 · {{ store.dataStats.grades }} 个牌号 · {{ store.dataStats.rows }} 行排程</span>
            </div>
            <div class="storage-buttons">
              <v-btn variant="tonal" color="primary" size="small" prepend-icon="mdi-folder-open-outline" @click="store.openDataFolder()">打开数据目录</v-btn>
              <v-btn variant="outlined" size="small" prepend-icon="mdi-download-outline" @click="doExportBackup">导出备份</v-btn>
              <v-btn variant="outlined" size="small" prepend-icon="mdi-upload-outline" @click="doImportBackup">导入备份</v-btn>
              <v-btn variant="text" color="error" size="small" prepend-icon="mdi-restore" @click="resetConfirmOpen = true">恢复示例数据</v-btn>
            </div>
          </div>
        </section>

        <section class="md-card">
          <div class="md-card__header">
            <h2 class="md-card__title">工作日信息同步</h2>
            <div class="holiday-header">
              <span class="sc-chip" :class="holidayStatusChipClass">{{ holidayStatusLabel }}</span>
              <v-btn
                variant="tonal"
                color="primary"
                size="small"
                prepend-icon="mdi-sync"
                :loading="syncing"
                :disabled="syncing"
                @click="doManualSync"
              >
                手动同步
              </v-btn>
            </div>
          </div>
          <div class="md-card__body">
            <div class="holiday-list">
              <div v-for="item in holidayYears" :key="item.year" class="holiday-row">
                <span class="holiday-row__name mono">{{ item.year }} 年</span>
                <span class="holiday-row__detail">{{ item.detail }}</span>
                <span class="sc-chip" :class="item.covered ? 'sc-chip--ok' : 'sc-chip--warning'">{{ item.covered ? '已同步' : '按农历推算' }}</span>
              </div>
            </div>
            <div class="holiday-list">
              <div v-for="source in holidaySources" :key="source.id" class="holiday-row">
                <span class="holiday-row__name">{{ source.label }}</span>
                <span class="holiday-row__detail">{{ source.detail ? `${source.detail} · ${source.checkedLabel}` : source.checkedLabel }}</span>
                <span class="sc-chip" :class="sourceChipClass(source.status)">{{ sourceStatusLabel(source.status) }}</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>

    <ConfirmDialog v-model="importConfirmOpen" title="导入数据备份？" :message="importMessage" confirm-text="覆盖并导入" confirm-color="error" icon="mdi-database-import-outline" warn @update:model-value="(value) => { if (!value) importPreview = null }" @confirm="confirmImport" />
    <ConfirmDialog v-model="resetConfirmOpen" title="恢复示例数据？" message="将覆盖当前装置、牌号、切换规则、负面清单、全部排程与工作时段等设置，恢复为内置示例数据。本机 APP 账号与同步设置会保留。此操作不可撤销，建议先导出备份。" confirm-text="恢复示例数据" confirm-color="error" icon="mdi-restore" warn @confirm="confirmReset" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import ConfirmDialog from '@/components/dialogs/ConfirmDialog.vue'
import TimePickerField from '@/components/pickers/TimePickerField.vue'
import { formatDateTimeFull, formatWorkPeriods, minutesToTime, parseTimeToMinutes, workPeriodsMinutes } from '@/core/datetime'
import { getHolidayYearMeta } from '@/core/holidays'
import { getHolidayWindowYears, holidaySyncState, manualSyncHolidays, type HolidaySourceState } from '@/services/holiday-sync'
import type { ImportPreview } from '@/stores/app'
import type { ThemeMode, WorkPeriod } from '@/core/types'
import { useAppStore } from '@/stores/app'

const store = useAppStore()

const weekdays = [
  { value: 1, label: '周一', short: '一' },
  { value: 2, label: '周二', short: '二' },
  { value: 3, label: '周三', short: '三' },
  { value: 4, label: '周四', short: '四' },
  { value: 5, label: '周五', short: '五' },
  { value: 6, label: '周六', short: '六' },
  { value: 7, label: '周日', short: '日' },
]

const themeOptions: { value: ThemeMode; label: string; icon: string }[] = [
  { value: 'light', label: '浅色', icon: 'mdi-white-balance-sunny' },
  { value: 'dark', label: '深色', icon: 'mdi-weather-night' },
  { value: 'system', label: '跟随系统', icon: 'mdi-theme-light-dark' },
]

const workError = ref('')
const importConfirmOpen = ref(false)
const importPreview = ref<ImportPreview | null>(null)
const resetConfirmOpen = ref(false)

const toMin = (value: string): number => parseTimeToMinutes(value) ?? 0
const fromMin = (value: number): string => minutesToTime(value)

const periodsLabel = computed(() => formatWorkPeriods(store.settings.workPeriods))
const periodSegments = computed(() =>
  store.settings.workPeriods.map((period, index) => {
    const start = toMin(period.start)
    const end = toMin(period.end)
    return { index, left: (start / 1440) * 100, width: Math.max(0, ((end - start) / 1440) * 100) }
  }),
)
const workHours = computed(() => {
  const minutes = workPeriodsMinutes(store.settings.workPeriods)
  const hours = minutes / 60
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1)
})
const localUpdatedLabel = computed(() => {
  const date = new Date(store.data.meta.updatedAt)
  return Number.isNaN(date.getTime()) ? '—' : formatDateTimeFull(date)
})

const syncing = ref(false)

// 年份来自滚动窗口（上一年 / 本年 / 下一年），跨年后自动后移
const holidayYears = computed(() =>
  getHolidayWindowYears().map((year) => {
    const meta = getHolidayYearMeta(year)
    const covered = meta.covered && holidaySyncState.coveredYears.includes(year)
    const updated = meta.updatedAt ? formatDateTimeFull(new Date(meta.updatedAt)) : ''
    return {
      year,
      covered,
      detail: covered ? [meta.source, updated].filter(Boolean).join(' · ') : meta.source,
    }
  }),
)
const holidaySources = computed(() =>
  holidaySyncState.sources.map((source) => ({
    ...source,
    checkedLabel: source.checkedAt ? `检查于 ${formatDateTimeFull(new Date(source.checkedAt))}` : '尚未检测',
  })),
)
const holidayStatusLabel = computed(() => {
  if (holidaySyncState.running) return '同步中'
  return holidaySyncState.coveredYears.includes(new Date().getFullYear()) ? '本年已同步' : '本年未同步'
})
const holidayStatusChipClass = computed(() => {
  if (holidaySyncState.running) return 'sc-chip--info'
  return holidaySyncState.coveredYears.includes(new Date().getFullYear()) ? 'sc-chip--ok' : 'sc-chip--warning'
})

async function doManualSync(): Promise<void> {
  if (syncing.value) return
  syncing.value = true
  try {
    const summary = await manualSyncHolidays()
    if (summary.updated.length > 0) {
      const text = `已同步 ${summary.updated.map((year) => `${year} 年`).join('、')}工作日信息`
      if (summary.failed.length > 0) {
        store.notify(`${text}；${summary.failed.map((year) => `${year} 年`).join('、')}暂无可用的官方安排`, 'warning')
      } else {
        store.notify(text, 'success')
      }
    } else {
      store.notify('暂未获取到工作日信息，数据源可能尚未发布或网络不可用', 'warning')
    }
  } catch (error) {
    store.notify((error as Error).message || '同步失败', 'error')
  } finally {
    syncing.value = false
  }
}

function sourceStatusLabel(status: HolidaySourceState): string {
  if (status === 'ok') return '连通'
  if (status === 'failed') return '不可用'
  return '未检测'
}

function sourceChipClass(status: HolidaySourceState): string {
  if (status === 'ok') return 'sc-chip--ok'
  if (status === 'failed') return 'sc-chip--error'
  return 'sc-chip--info'
}
const importMessage = computed(() => {
  const preview = importPreview.value
  if (!preview?.data) return ''
  const data = preview.data
  const scheduleCount = Object.keys(data.schedules ?? {}).length
  const exported = preview.exportedAt && !Number.isNaN(new Date(preview.exportedAt).getTime()) ? formatDateTimeFull(new Date(preview.exportedAt)) : '未知'
  return `备份时间：${exported}\n包含 ${data.devices.length} 个装置、${data.grades.length} 个牌号、${data.transitions.length} 条切换规则、${data.negativeList.length} 条负面规则、${scheduleCount} 份排程。\n\n导入后将覆盖本机全部业务数据（本机 APP 账号与同步设置会保留）。此操作不可撤销。`
})

function suggestNextPeriod(periods: WorkPeriod[]): WorkPeriod[] | null {
  if (periods.length === 0) return [{ start: '08:00', end: '17:00' }]
  if (periods.length >= 4) return null
  const sorted = [...periods].sort((a, b) => toMin(a.start) - toMin(b.start))
  const dayEnd = 23 * 60 + 59
  const lastEnd = toMin(sorted[sorted.length - 1].end)
  const afterStart = lastEnd + 60
  if (afterStart < dayEnd) {
    const afterEnd = Math.min(afterStart + 240, dayEnd)
    if (afterEnd > afterStart) return [...periods, { start: fromMin(afterStart), end: fromMin(afterEnd) }]
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const gapStart = toMin(sorted[i].end) + 60
    const gapEnd = toMin(sorted[i + 1].start) - 60
    if (gapEnd - gapStart >= 60) {
      return [...periods, { start: fromMin(gapStart), end: fromMin(Math.min(gapStart + 240, gapEnd)) }]
    }
  }
  const firstStart = toMin(sorted[0].start)
  if (firstStart - 60 >= 60) {
    const end = firstStart - 60
    const start = Math.max(0, end - 240)
    return [...periods, { start: fromMin(start), end: fromMin(end) }]
  }
  return null
}

function onPeriodChange(index: number, field: 'start' | 'end', value: string): void {
  workError.value = ''
  if (!value) return
  const next = store.settings.workPeriods.map((period, i) => (i === index ? { ...period, [field]: value } : { ...period }))
  try {
    store.updateSettings({ workPeriods: next })
  } catch (e) {
    workError.value = (e as Error).message || '工作时段设置失败'
    store.notify(workError.value, 'error')
  }
}

function addPeriod(): void {
  workError.value = ''
  const next = suggestNextPeriod(store.settings.workPeriods)
  if (!next) {
    store.notify('最多设置 4 个工作时段，或当前没有可添加的空闲时段', 'info')
    return
  }
  try {
    store.updateSettings({ workPeriods: next })
  } catch (e) {
    workError.value = (e as Error).message || '新增工作时段失败'
    store.notify(workError.value, 'error')
  }
}

function removePeriod(index: number): void {
  if (store.settings.workPeriods.length <= 1) return
  workError.value = ''
  const next = store.settings.workPeriods.filter((_, i) => i !== index)
  try {
    store.updateSettings({ workPeriods: next })
  } catch (e) {
    workError.value = (e as Error).message || '删除工作时段失败'
    store.notify(workError.value, 'error')
  }
}

function toggleWorkday(day: number): void {
  const set = new Set(store.settings.workDays)
  if (set.has(day)) set.delete(day)
  else set.add(day)
  try {
    store.updateSettings({ workDays: Array.from(set) })
  } catch (e) {
    store.notify((e as Error).message || '至少选择一个常规工作日', 'error')
  }
}

function setTheme(value: ThemeMode): void {
  store.updateSettings({ theme: value })
}

async function doExportBackup(): Promise<void> {
  const result = await store.exportBackup()
  if (result.canceled) return
  if (result.error) {
    store.notify(result.error, 'error')
    return
  }
  store.notify(result.filePath ? `已导出数据备份：${result.filePath}` : '已导出数据备份', 'success')
}

async function doImportBackup(): Promise<void> {
  const preview = await store.readImportFile()
  if (!preview.ok) {
    if (preview.error) store.notify(preview.error, 'error')
    return
  }
  importPreview.value = preview
  importConfirmOpen.value = true
}

function confirmImport(): void {
  const preview = importPreview.value
  if (!preview?.data) {
    importConfirmOpen.value = false
    return
  }
  try {
    store.applyImportedData(preview.data, true)
    store.notify('已导入数据备份，本机同步设置已保留', 'success')
  } catch (e) {
    store.notify((e as Error).message || '导入失败', 'error')
  } finally {
    importConfirmOpen.value = false
    importPreview.value = null
  }
}

async function confirmReset(): Promise<void> {
  resetConfirmOpen.value = false
  try {
    await store.resetDemoData()
    store.notify('已恢复内置示例数据', 'success')
  } catch (e) {
    store.notify((e as Error).message || '恢复示例数据失败', 'error')
  }
}
</script>

<style scoped>
.settings-grid { display: grid; grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr); gap: 16px; align-items: start; }
.settings-col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.setting-icon { width: 36px; height: 36px; flex: 0 0 36px; border-radius: 12px; display: grid; place-items: center; background: rgb(var(--v-theme-primary-container)); color: rgb(var(--v-theme-on-primary-container)); }
.time-timeline { padding: 2px 4px 0; }
.time-timeline__summary { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; font-size: 12.5px; color: rgb(var(--v-theme-on-surface-variant)); }
.time-timeline__summary span { font-family: var(--sc-font-mono); font-weight: 650; color: rgb(var(--v-theme-primary)); }
.time-timeline__summary b { font-size: 13px; color: rgb(var(--v-theme-on-surface)); }
.time-timeline__track { position: relative; height: 14px; border-radius: 999px; background: rgb(var(--v-theme-surface-container-high)); }
.time-timeline__range { position: absolute; top: 0; height: 14px; min-width: 3px; border-radius: 999px; background: linear-gradient(90deg, rgb(var(--v-theme-primary)), rgb(var(--v-theme-secondary))); box-shadow: 0 2px 8px rgb(var(--v-theme-primary) / 0.22); }
.time-timeline__ticks { display: flex; justify-content: space-between; margin-top: 7px; font-family: var(--sc-font-mono); font-size: 9.5px; color: rgb(var(--v-theme-on-surface-variant)); opacity: 0.8; }
.time-periods { display: flex; flex-direction: column; gap: 8px; margin: 18px 0 12px; }
.time-period-row { display: flex; align-items: flex-end; gap: 8px; padding: 9px 10px; border-radius: 14px; background: rgb(var(--v-theme-surface-container-low) / 0.65); }
.time-period-index { width: 22px; height: 38px; display: grid; place-items: center; font-size: 11px; font-weight: 700; color: rgb(var(--v-theme-on-surface-variant)); flex: 0 0 22px; }
.time-field { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 0; }
.time-field__label { font-size: 10.5px; font-weight: 650; color: rgb(var(--v-theme-on-surface-variant)); }
.time-field__input { height: 38px; font-size: 14px; font-weight: 650; padding: 0 8px; }
.time-dash { padding-bottom: 9px; color: rgb(var(--v-theme-on-surface-variant)); }
.period-remove { width: 30px; height: 38px; border: 0; border-radius: 10px; background: transparent; color: rgb(var(--v-theme-on-surface-variant)); display: grid; place-items: center; cursor: pointer; flex: 0 0 30px; transition: background 0.15s var(--sc-ease), color 0.15s var(--sc-ease); }
.period-remove:hover:not(:disabled) { background: rgb(var(--v-theme-error-container)); color: rgb(var(--v-theme-error)); }
.period-remove:disabled { opacity: 0.3; cursor: default; }
.weekday-picker { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
.weekday-btn { display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 9px 2px 8px; border-radius: 13px; border: 1.5px solid var(--sc-card-border); background: rgb(var(--v-theme-surface-container-low) / 0.55); color: rgb(var(--v-theme-on-surface-variant)); font-family: inherit; cursor: pointer; position: relative; transition: background 0.15s var(--sc-ease), border-color 0.15s var(--sc-ease), color 0.15s var(--sc-ease); }
.weekday-btn:hover { background: rgb(var(--v-theme-surface-container-low)); }
.weekday-btn.is-active { border-color: rgb(var(--v-theme-primary)); background: rgb(var(--v-theme-primary-container) / 0.58); color: rgb(var(--v-theme-on-primary-container)); }
.weekday-btn__short { font-size: 15px; font-weight: 750; line-height: 1.2; }
.weekday-btn__full { font-size: 9.5px; font-weight: 600; opacity: 0.8; }
.weekday-btn .v-icon { position: absolute; top: 4px; right: 4px; color: rgb(var(--v-theme-primary)); }
.theme-picker { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px; }
.theme-option { display: flex; flex-direction: column; gap: 7px; padding: 8px; border-radius: 16px; border: 1.5px solid var(--sc-card-border); background: transparent; color: rgb(var(--v-theme-on-surface)); font-family: inherit; cursor: pointer; transition: border-color 0.15s var(--sc-ease), background 0.15s var(--sc-ease); }
.theme-option:hover { background: rgb(var(--v-theme-surface-container-low) / 0.6); }
.theme-option.is-active { border-color: rgb(var(--v-theme-primary)); background: rgb(var(--v-theme-primary-container) / 0.36); }
.theme-option__preview { display: flex; flex-direction: column; gap: 4px; height: 52px; padding: 8px; border-radius: 11px; border: 1px solid var(--sc-card-border); }
.theme-option__preview i { display: block; height: 5px; border-radius: 999px; }
.theme-option__preview i:nth-child(1) { width: 58%; }
.theme-option__preview i:nth-child(2) { width: 82%; opacity: 0.55; }
.theme-option__preview i:nth-child(3) { width: 40%; opacity: 0.35; }
.theme-option__preview--light { background: #f5fbf8; }
.theme-option__preview--light i { background: #006a60; }
.theme-option__preview--dark { background: #101715; }
.theme-option__preview--dark i { background: #80d5c8; }
.theme-option__preview--system { background: linear-gradient(120deg, #f5fbf8 0 50%, #101715 50% 100%); }
.theme-option__preview--system i { background: linear-gradient(90deg, #006a60 0 50%, #80d5c8 50% 100%); }
.theme-option__label { display: inline-flex; align-items: center; justify-content: center; gap: 4px; font-size: 11.5px; font-weight: 650; }
.path-box { padding: 10px 12px; border-radius: 12px; background: rgb(var(--v-theme-surface-container-low)); }
.path-box__label { display: block; font-size: 10px; font-weight: 700; letter-spacing: 0.06em; color: rgb(var(--v-theme-on-surface-variant)); margin-bottom: 4px; }
.path-box__value { display: block; font-family: var(--sc-font-mono); font-size: 11.5px; line-height: 1.55; color: rgb(var(--v-theme-on-surface)); overflow-wrap: anywhere; user-select: all; }
.data-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; margin-top: 9px; font-size: 10.5px; color: rgb(var(--v-theme-on-surface-variant)); }
.storage-buttons { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; margin-top: 12px; }
.holiday-header { display: flex; align-items: center; gap: 8px; }
.holiday-list { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
.holiday-list + .holiday-list { padding-top: 10px; border-top: 1px solid var(--sc-card-border); }
.holiday-row { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 12px; background: rgb(var(--v-theme-surface-container-low)); }
.holiday-row__name { flex: 0 0 auto; font-size: 11.5px; font-weight: 700; color: rgb(var(--v-theme-on-surface)); white-space: nowrap; }
.holiday-row__detail { flex: 1; min-width: 0; font-size: 10.5px; line-height: 1.45; color: rgb(var(--v-theme-on-surface-variant)); overflow-wrap: anywhere; }
.holiday-row .sc-chip { flex: 0 0 auto; }
@media (max-width: 1050px) { .settings-grid { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 560px) { .weekday-picker { grid-template-columns: repeat(4, minmax(0, 1fr)); } .time-period-row { flex-wrap: wrap; } .time-period-index { display: none; } }
</style>