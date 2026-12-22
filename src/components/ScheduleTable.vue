<template>
  <div class="md-card schedule-card">
    <div class="md-card__header">
      <div>
        <h2 class="md-card__title">牌号切换排程</h2>
      </div>
      <div class="md-card__actions">
        <v-btn variant="tonal" color="primary" size="small" prepend-icon="mdi-plus" @click="handleAddRow">
          添加一行
        </v-btn>
        <v-menu location="bottom end">
          <template #activator="{ props }">
            <v-btn v-bind="props" icon="mdi-dots-horizontal" variant="text" size="small" aria-label="排程操作" />
          </template>
          <v-list density="compact">
            <v-list-item prepend-icon="mdi-eraser-variant" title="清空当前排程" @click="clearDialog = true" />
          </v-list>
        </v-menu>
      </div>
    </div>

    <div class="schedule-table-wrap">
      <table class="schedule-table">
        <colgroup>
          <col style="width: 36px" />
          <col style="width: 170px" />
          <col style="width: 178px" />
          <col style="width: 130px" />
          <col style="width: 76px" />
          <col style="width: 92px" />
          <col style="width: 74px" />
          <col style="width: 124px" />
          <col style="width: 146px" />
          <col style="width: 84px" />
          <col style="width: 36px" />
        </colgroup>
        <thead>
          <tr>
            <th class="col-index">#</th>
            <th>切入时间</th>
            <th>切出时间</th>
            <th>生产牌号</th>
            <th class="th-right">计划产量 (t)</th>
            <th class="th-right">切入过渡料 (t)</th>
            <th class="th-right">负荷 (t/h)</th>
            <th class="th-right">理论生产时长</th>
            <th>理论下次切换</th>
            <th class="col-status">检查</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :id="`schedule-row-${row.index}`"
            :key="row.raw.id"
            :class="[rowClass(row), { 'month-start-row': row.isMonthStart, 'month-end-row': row.isMonthEnd }]"
          >
            <td class="col-index">
              <span class="row-index" :class="`row-index--${row.status}`">{{ row.index + 1 }}</span>
            </td>

            <td class="col-start">
              <div v-if="row.startDate" class="time-cell mono">
                <span v-if="row.isMonthStart" class="time-prefix">月初</span>
                <span>{{ formatDateTimeWithWeekday(row.startDate) }}</span>
              </div>
              <div v-else class="time-cell is-empty mono">—</div>
            </td>

            <td class="col-end">
              <DateTimePickerField
                class="schedule-picker"
                :model-value="row.endTime"
                :invalid="!row.isMonthEnd && !row.endDate"
                :fallback="rowFallback(row)"
                :min="rowBounds[row.index]?.min ?? null"
                :max="rowBounds[row.index]?.max ?? null"
                :placeholder="row.isMonthEnd ? '留空按月末计算' : '选择切出时间'"
                title="切出时间（本生产时段结束时间）"
                show-weekday
                @update:model-value="onEndTimeChange(row.index, $event)"
              />
            </td>

            <td class="col-grade">
              <template v-if="row.isMonthStart">
                <div class="grade-stack">
                  <div
                    v-if="monthStartMode === 'inherit'"
                    class="locked-grade"
                    :class="{ 'is-empty': !row.gradeName }"
                    :title="inheritedTitle"
                  >
                    <span>{{ row.gradeName || '上月无牌号' }}</span>
                    <v-icon v-if="row.gradeName" icon="mdi-link-variant" size="12" />
                  </div>
                  <select
                    v-else
                    class="sc-input sc-select"
                    :class="{ 'is-empty': !row.gradeId }"
                    :value="row.gradeId || ''"
                    title="选择月初生产牌号"
                    @change="onMonthStartGradeChange($event)"
                  >
                    <option value="" disabled>{{ gradeOptions.length ? '选择月初牌号' : '暂无牌号' }}</option>
                    <option v-for="grade in gradeOptions" :key="grade.id" :value="grade.id" :disabled="grade.id === (rows[1]?.gradeId ?? null)">{{ grade.name }}</option>
                  </select>
                  <button
                    type="button"
                    class="sc-switch"
                    :class="{ 'is-on': monthStartMode === 'inherit' }"
                    role="switch"
                    :aria-checked="monthStartMode === 'inherit'"
                    title="开启：沿用上月最后一个切入牌号；关闭：自定义月初牌号"
                    @click="onMonthStartModeChange(monthStartMode !== 'inherit')"
                  >
                    <span class="sc-switch__track"><span class="sc-switch__thumb" /></span>
                    <span class="sc-switch__label">沿用上月牌号</span>
                  </button>
                </div>
              </template>
              <template v-else>
                <select
                  class="sc-input sc-select"
                  :class="{ 'is-empty': !row.gradeId }"
                  :value="row.gradeId || ''"
                  title="选择本时段生产牌号"
                  @change="onGradeChange(row.index, $event)"
                >
                  <option value="" disabled>{{ gradeOptions.length ? '选择生产牌号' : '暂无牌号' }}</option>
                  <option v-for="grade in gradeOptions" :key="grade.id" :value="grade.id" :disabled="grade.id === row.prevGradeId">{{ grade.name }}</option>
                </select>
              </template>
            </td>

            <td class="col-plan">
              <input
                type="number"
                min="0"
                step="0.1"
                inputmode="decimal"
                class="sc-input sc-input--num"
                :class="{ 'is-invalid': row.raw.plannedQty != null && !(row.raw.plannedQty > 0) }"
                :value="row.raw.plannedQty ?? ''"
                placeholder="0"
                title="计划产量（吨，选填；未填不计算理论生产时长与理论下次切换）"
                @change="onPlanChange(row.index, $event)"
              />
            </td>

            <td class="col-trans">
              <template v-if="row.isMonthStart">
                <div class="placeholder-dash">—</div>
              </template>
              <template v-else>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  inputmode="decimal"
                  class="sc-input sc-input--num"
                  :class="{ 'is-invalid': row.raw.transitionManual && row.raw.transitionQty != null && row.raw.transitionQty < 0 }"
                  :value="row.transitionQty ?? ''"
                  :placeholder="transitionPlaceholder(row)"
                  title="切入过渡料量（吨）"
                  @change="onTransitionChange(row.index, $event)"
                />
                <div class="cell-sub cell-sub--trans">
                  <template v-if="row.transitionSource === 'auto-hours' || row.transitionSource === 'auto-qty'">
                    <span class="auto-tag">
                      <v-icon icon="mdi-auto-fix" size="11" />
                      {{ row.transitionHint }}
                    </span>
                  </template>
                  <template v-else-if="row.transitionSource === 'manual'">
                    <button
                      v-if="row.hasTransitionRule"
                      type="button"
                      class="auto-reset auto-reset--preset"
                      :title="`恢复按切换规则自动计算（${row.transitionHint}）`"
                      @click="store.resetRowTransitionAuto(row.index)"
                    >
                      恢复预设{{ transitionPresetLabel(row) }}
                    </button>
                    <span v-else class="cell-hint">手动</span>
                  </template>
                  <template v-else>
                    <span class="cell-hint" :title="row.gradeId && row.prevGradeId ? '未收录该牌号顺序的切换规则，可手动填写过渡料量' : '请先选择生产牌号'">
                      {{ row.gradeId && row.prevGradeId ? '未收录规则' : '待选牌号' }}
                    </span>
                  </template>
                </div>
              </template>
            </td>

            <td class="col-load">
              <input
                type="number"
                min="0"
                step="0.1"
                inputmode="decimal"
                class="sc-input sc-input--num"
                :class="{ 'is-invalid': row.raw.load != null && !(row.raw.load > 0) }"
                :value="row.raw.load ?? ''"
                :placeholder="loadPlaceholder(row)"
                :title="loadInputTitle(row)"
                @change="onLoadChange(row.index, $event)"
              />
              <div
                v-if="needsDefaultLoadHint(row)"
                class="cell-sub warn-text"
                title="该牌号未设置默认负荷，请到牌号管理设置或在此手动填写"
              >
                未设默认
              </div>
            </td>

            <td class="col-duration">
              <template v-if="row.durationHours != null">
                <div class="computed-main mono duration-text">{{ row.durationHours.toFixed(2) }} h</div>
                <div class="cell-sub duration-sub">{{ formatDurationCompact(row.durationHours) }}</div>
              </template>
              <div v-else class="placeholder-dash">—</div>
            </td>

            <td class="col-next">
              <template v-if="row.nextSwitch">
                <div class="next-main mono time-cell">{{ formatDateTimeWithWeekday(row.nextSwitch) }}</div>
                <div class="cell-sub next-sub">
                  <span :class="nextDayOk(row.nextSwitch) ? 'ok-text' : 'warn-text'">{{ nextDayText(row.nextSwitch) }}</span>
                  <span class="sep">·</span>
                  <span :class="nextHourOk(row.nextSwitch) ? 'ok-text' : 'danger-text'">{{ nextHourOk(row.nextSwitch) ? '工作时段' : '非工作时段' }}</span>
                </div>
              </template>
              <div v-else class="placeholder-dash">—</div>
            </td>

            <td class="col-status">
              <span class="sc-chip" :class="statusChipClass(row)" :title="statusTitle(row)">
                <v-icon :icon="statusIcon(row)" size="12" />
                {{ statusLabel(row) }}
              </span>
            </td>

            <td class="col-action">
              <button
                type="button"
                class="row-delete"
                :title="rows.length <= 1 ? '清空本行' : '删除本行'"
                :aria-label="rows.length <= 1 ? '清空本行' : '删除本行'"
                @click="handleRemove(row.index)"
              >
                <v-icon icon="mdi-delete-outline" size="16" />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <v-dialog v-model="clearDialog" max-width="430">
      <v-card class="confirm-card">
        <div class="confirm-card__icon confirm-card__icon--warn">
          <v-icon icon="mdi-eraser-variant" size="24" />
        </div>
        <h3 class="confirm-card__title">清空当前排程？</h3>
        <p class="confirm-card__text">
          将清空「{{ store.currentDevice.name }} · {{ store.ui.year }}年{{ store.ui.month }}月」的全部生产时段，仅保留一行空白时段；月初牌号配置保留。此操作不可撤销。
        </p>
        <div class="confirm-card__actions">
          <v-btn variant="text" @click="clearDialog = false">取消</v-btn>
          <v-btn color="error" variant="flat" @click="confirmClear">确认清空</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  formatDateTimeWithWeekday,
  formatDurationCompact,
  formatLocalDateTime,
  getSettlementRange,
  getWeekday,
  isTimeInWorkHours,
  parseLocalDateTime,
  weekdayName,
} from '@/core/datetime'
import { getWorkdayResult } from '@/core/holidays'
import type { RowCalc } from '@/core/types'
import DateTimePickerField from '@/components/pickers/DateTimePickerField.vue'
import { useAppStore } from '@/stores/app'

const props = withDefaults(defineProps<{ highlightIndex?: number | null }>(), { highlightIndex: null })
const store = useAppStore()
const clearDialog = ref(false)

const rows = computed(() => store.calc.rows)
const gradeOptions = computed(() => store.deviceGrades)
const monthStartMode = computed(() => store.monthStartMode)
const inheritedTitle = computed(() =>
  store.inheritedMonthStartGradeId
    ? '沿用上月最后一个切入牌号，负荷默认取该牌号默认负荷'
    : '上月没有可沿用的切入牌号，请关闭开关后自定义月初牌号',
)

const fallbackDateTime = computed(() => {
  const month = String(store.ui.month).padStart(2, '0')
  return `${store.ui.year}-${month}-01T08:00`
})

/** 每行切出时间可选范围：结算区间 ∩ [本行切入时间, 下一行切出时间] */
const rowBounds = computed(() => {
  const range = getSettlementRange(store.ui.year, store.ui.month)
  const rangeMin = range.start.getTime()
  const rangeMax = range.end.getTime()
  return rows.value.map((row, index) => {
    let minMs = row.startDate?.getTime() ?? rangeMin
    let maxMs = rangeMax
    const next = parseLocalDateTime(rows.value[index + 1]?.endTime)
    if (next && next.getTime() < maxMs) maxMs = next.getTime()
    if (minMs > maxMs) {
      minMs = rangeMin
      maxMs = rangeMax
    }
    return {
      min: formatLocalDateTime(new Date(minMs)),
      max: formatLocalDateTime(new Date(maxMs)),
    }
  })
})

watch(
  () => props.highlightIndex,
  async (index) => {
    if (index == null) return
    await nextTick()
    const element = document.getElementById(`schedule-row-${index}`)
    element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  },
)

function readNumber(event: Event): number | null {
  const value = (event.target as HTMLInputElement).value
  if (value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function rowFallback(row: RowCalc): string {
  const range = getSettlementRange(store.ui.year, store.ui.month)
  if (row.isMonthEnd) return formatLocalDateTime(range.end)
  if (row.nextSwitch) return formatLocalDateTime(row.nextSwitch)
  if (row.startDate) {
    const candidate = new Date(Math.min(row.startDate.getTime() + 3600000, range.end.getTime()))
    return formatLocalDateTime(candidate)
  }
  return fallbackDateTime.value
}

function onEndTimeChange(index: number, value: string | null): void {
  try {
    store.setRowEndTime(index, value || null)
  } catch (e) {
    store.notify((e as Error).message || '切出时间设置失败', 'error')
  }
}

function onMonthStartGradeChange(event: Event): void {
  const select = event.target as HTMLSelectElement
  const value = select.value
  try {
    store.setMonthStartGrade(value || null)
  } catch (e) {
    select.value = store.calc.rows[0]?.gradeId || ''
    store.notify((e as Error).message || '月初牌号选择失败', 'error')
  }
}

function onMonthStartModeChange(inherit: boolean): void {
  try {
    store.setMonthStartMode(inherit ? 'inherit' : 'custom')
  } catch (e) {
    store.notify((e as Error).message || '月初牌号模式设置失败', 'error')
  }
}

function loadPlaceholder(row: RowCalc): string {
  const defaultLoad = row.grade?.defaultLoad
  if (defaultLoad != null) return String(defaultLoad)
  return row.gradeId ? '未设' : '0'
}

function transitionPresetLabel(row: RowCalc): string {
  if (row.transitionPresetQty == null) return '—'
  const value = Number.isInteger(row.transitionPresetQty)
    ? String(row.transitionPresetQty)
    : String(Math.round(row.transitionPresetQty * 10) / 10)
  return `${value}t`
}

function needsDefaultLoadHint(row: RowCalc): boolean {
  return !!row.grade && row.grade.defaultLoad == null && row.raw.load == null
}

function loadInputTitle(row: RowCalc): string {
  const gradeName = row.gradeName || '生产牌号'
  const defaultLoad = row.grade?.defaultLoad
  if (defaultLoad != null) {
    return `负荷（t/h），默认取生产牌号「${gradeName}」默认负荷 ${defaultLoad}，可手动修改`
  }
  return `负荷（t/h），生产牌号「${gradeName}」未设置默认负荷，可在此手动填写或到牌号管理设置`
}

function onGradeChange(index: number, event: Event): void {
  const select = event.target as HTMLSelectElement
  const value = select.value
  try {
    store.setRowGrade(index, value || null)
  } catch (e) {
    select.value = store.calc.rows[index]?.gradeId || ''
    store.notify((e as Error).message || '生产牌号选择失败', 'error')
  }
}

function onPlanChange(index: number, event: Event): void {
  store.setRowPlan(index, readNumber(event))
}

function onLoadChange(index: number, event: Event): void {
  store.setRowLoad(index, readNumber(event))
}

function onTransitionChange(index: number, event: Event): void {
  store.setRowTransition(index, readNumber(event))
}

function transitionPlaceholder(row: RowCalc): string {
  if (row.transitionSource === 'auto-hours' || row.transitionSource === 'auto-qty') return ''
  return row.gradeId && row.prevGradeId ? '待填写' : '—'
}

function nextDayOk(date: Date): boolean {
  return getWorkdayResult(date, store.settings).isWorkday
}

function nextDayText(date: Date): string {
  const info = getWorkdayResult(date, store.settings)
  if (info.isWorkday) return info.kind === 'makeup' ? '调休' : '工作日'
  if (info.kind === 'holiday') return '节假日'
  return '周末'
}

function nextHourOk(date: Date): boolean {
  return isTimeInWorkHours(date, store.settings.workPeriods)
}

function statusLabel(row: RowCalc): string {
  const primary = row.issues.find((issue) => issue.severity === 'error') ?? row.issues.find((issue) => issue.severity === 'warning')
  if (primary) {
    const map: Record<string, string> = {
      negative: '负面清单',
      time_reversed: '时间顺序',
      non_workday: '非工作日',
      non_workhours: '非工作时段',
      same_grade: '牌号相同',
      out_of_range: '超出区间',
      incomplete: '待完善',
    }
    return map[primary.type] || primary.title
  }
  if (!row.complete) return '待完善'
  return '正常'
}

function statusChipClass(row: RowCalc): string {
  if (row.status === 'error') return 'sc-chip--error'
  if (row.status === 'warning') return 'sc-chip--warning'
  if (row.status === 'incomplete') return 'sc-chip--info'
  return 'sc-chip--ok'
}

function statusIcon(row: RowCalc): string {
  if (row.status === 'error') return 'mdi-alert-octagon-outline'
  if (row.status === 'warning') return 'mdi-alert-outline'
  if (row.status === 'incomplete') return 'mdi-pencil-outline'
  return 'mdi-check-circle-outline'
}

function statusTitle(row: RowCalc): string {
  if (row.issues.length === 0) return '检查通过：工作日、工作时段、未命中负面清单'
  return row.issues.map((issue) => issue.message).join('；')
}

function rowClass(row: RowCalc): Record<string, boolean> {
  return {
    [`row--${row.status}`]: true,
    'is-highlighted': props.highlightIndex === row.index,
  }
}

async function handleAddRow(): Promise<void> {
  const oldIndex = rows.value.length - 1
  const index = store.addRow()
  await nextTick()
  const oldElement = document.getElementById(`schedule-row-${oldIndex}`)
  oldElement?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  const oldTrigger = oldElement?.querySelector('.schedule-picker') as HTMLButtonElement | null
  oldTrigger?.focus()
  if (index > 0) {
    store.notify('原月末行已转为普通生产时段，请补充切出时间（计划产量可选）', 'info')
  }
}

function handleRemove(index: number): void {
  const onlyOne = rows.value.length <= 1
  store.removeRow(index)
  store.notify(onlyOne ? '已清空本行' : `已删除第 ${index + 1} 行`, 'info')
}

function confirmClear(): void {
  store.clearSchedule()
  clearDialog.value = false
  store.notify('已清空当前排程，并保留月初牌号配置与一行空白时段', 'info')
}
</script>
<style scoped>
.schedule-card {
  margin-bottom: 16px;
}

.schedule-table-wrap {
  margin-top: 14px;
  overflow: auto;
  max-height: 600px;
  border-top: 1px solid var(--sc-card-border);
  border-bottom: 1px solid var(--sc-card-border);
}

.schedule-table {
  width: 100%;
  min-width: 1144px;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
}

.schedule-table thead th {
  position: sticky;
  top: 0;
  z-index: 3;
  height: 32px;
  padding: 0 6px;
  background: var(--sc-table-head);
  color: rgb(var(--v-theme-on-surface-variant));
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-align: left;
  white-space: nowrap;
  border-bottom: 1px solid rgba(var(--v-theme-outline-variant), 0.4);
  border-right: 1px solid rgba(var(--v-theme-outline-variant), 0.32);
}

.schedule-table thead th:last-child {
  border-right: none;
}

.schedule-table thead th.th-right {
  text-align: right;
}

.schedule-table tbody tr {
  height: 64px;
}

.schedule-table tbody td {
  padding: 6px;
  border-bottom: 1px solid rgba(var(--v-theme-outline-variant), 0.32);
  border-right: 1px solid rgba(var(--v-theme-outline-variant), 0.32);
  vertical-align: top;
  background: transparent;
  transition: background 0.16s var(--sc-ease);
}

.schedule-table tbody td:last-child {
  border-right: none;
}

.schedule-table .sc-input,
.schedule-table .picker-trigger,
.schedule-table .locked-grade {
  height: 32px;
}

.schedule-table tbody tr:last-child td {
  border-bottom: none;
}

.schedule-table tbody tr:hover td {
  background: var(--sc-row-hover);
}

.schedule-table tbody tr.row--incomplete td {
  background: rgba(var(--v-theme-surface-container-low), 0.42);
}

.schedule-table tbody tr.row--incomplete:hover td {
  background: var(--sc-row-hover);
}

.schedule-table tbody tr.is-highlighted td {
  background: rgba(var(--v-theme-primary-container), 0.46);
  animation: row-flash 0.9s var(--sc-ease);
}

@keyframes row-flash {
  0% {
    background: rgba(var(--v-theme-primary-container), 0.9);
  }
  100% {
    background: rgba(var(--v-theme-primary-container), 0.46);
  }
}

.col-index {
  text-align: center !important;
  padding-left: 8px !important;
  padding-right: 2px !important;
}

.row-index {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  margin-top: 3px;
  border-radius: 9px;
  font-family: var(--sc-font-mono);
  font-size: 12px;
  font-weight: 700;
  background: rgb(var(--v-theme-surface-container-high));
  color: rgb(var(--v-theme-on-surface-variant));
}

.row-index--ok {
  background: rgb(var(--v-theme-success-container));
  color: rgb(var(--v-theme-on-success-container));
}

.row-index--warning {
  background: rgb(var(--v-theme-warning-container));
  color: rgb(var(--v-theme-on-warning-container));
}

.row-index--error {
  background: rgb(var(--v-theme-error-container));
  color: rgb(var(--v-theme-on-error-container));
}

.row-index--incomplete {
  background: rgb(var(--v-theme-surface-container-high));
  color: rgb(var(--v-theme-on-surface-variant));
}

.cell-sub {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  margin-top: 4px;
  min-height: 16px;
  font-size: 10.5px;
  line-height: 1.25;
  color: rgb(var(--v-theme-on-surface-variant));
  white-space: nowrap;
  overflow: hidden;
}

.weekday {
  font-weight: 600;
  color: rgb(var(--v-theme-on-surface-variant));
}

.weekday.is-rest {
  color: rgb(var(--v-theme-warning));
}

.auto-tag {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 17px;
  padding: 0 5px;
  border-radius: 5px;
  background: rgba(var(--v-theme-primary-container), 0.75);
  color: rgb(var(--v-theme-on-primary-container));
  font-size: 9.5px;
  font-weight: 650;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.auto-tag--muted {
  background: rgb(var(--v-theme-surface-container-high));
  color: rgb(var(--v-theme-on-surface-variant));
}

.auto-reset {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  height: 18px;
  padding: 0 4px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: rgb(var(--v-theme-primary));
  font-family: inherit;
  font-size: 9.5px;
  font-weight: 650;
  cursor: pointer;
  flex: 0 0 auto;
}

.auto-reset:hover {
  background: rgba(var(--v-theme-primary), 0.1);
}

.cell-hint {
  font-size: 9.5px;
  color: rgb(var(--v-theme-on-surface-variant));
  opacity: 0.85;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cell-sub--trans {
  gap: 2px;
  justify-content: flex-end;
  min-height: 18px;
  margin-top: 2px;
  flex-wrap: nowrap;
  overflow: hidden;
}

.auto-reset--preset {
  min-width: 72px;
  max-width: 100%;
  justify-content: center;
  padding: 0 4px;
  gap: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  background: rgba(var(--v-theme-primary-container), 0.55);
  color: rgb(var(--v-theme-on-primary-container));
}

.auto-reset--preset:hover {
  background: rgba(var(--v-theme-primary-container), 0.85);
}

.col-next .next-sub {
  min-height: 18px;
  margin-top: 2px;
}

.locked-grade {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3px;
  height: 32px;
  padding: 0 8px;
  border-radius: 10px;
  background: rgba(var(--v-theme-surface-container-high), 0.55);
  color: rgb(var(--v-theme-on-surface));
  font-size: 12.5px;
  font-weight: 650;
  white-space: nowrap;
  overflow: hidden;
}

.locked-grade span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.locked-grade .v-icon {
  color: rgb(var(--v-theme-on-surface-variant));
  opacity: 0.7;
  flex: 0 0 auto;
}

.locked-grade.is-empty {
  color: rgb(var(--v-theme-on-surface-variant));
  font-weight: 500;
}

.computed-main {
  font-size: 12.5px;
  font-weight: 650;
  color: rgb(var(--v-theme-on-surface));
  white-space: nowrap;
  line-height: 1.3;
}

.computed-main.is-empty {
  color: rgb(var(--v-theme-on-surface-variant));
  opacity: 0.65;
  font-weight: 500;
}

.computed-unit {
  font-size: 10px;
  font-weight: 550;
  color: rgb(var(--v-theme-on-surface-variant));
  margin-left: 1px;
}

.col-duration,
.col-load,
.col-plan,
.col-trans {
  text-align: right;
}

.col-next .next-main {
  font-size: 12.5px;
  font-weight: 650;
  color: rgb(var(--v-theme-on-surface));
  white-space: nowrap;
}

.next-sub {
  gap: 3px;
  font-size: 10px;
}

.sep {
  opacity: 0.5;
}

.ok-text {
  color: rgb(var(--v-theme-on-surface-variant));
}

.warn-text {
  color: rgb(var(--v-theme-warning));
  font-weight: 650;
}

.danger-text {
  color: rgb(var(--v-theme-error));
  font-weight: 650;
}

.col-status {
  text-align: center;
}

.col-status .sc-chip {
  height: 23px;
  margin-top: 4px;
  padding: 0 4px;
  font-size: 10px;
  gap: 2px;
}

.month-start-row td {
  background: rgba(var(--v-theme-warning-container), 0.42);
}

.schedule-table tbody tr.month-start-row:hover td {
  background: rgba(var(--v-theme-warning-container), 0.52);
}

.month-start-tag {
  display: inline-grid;
  place-items: center;
  min-width: 28px;
  height: 22px;
  padding: 0 4px;
  border-radius: 8px;
  background: rgb(var(--v-theme-warning-container));
  color: rgb(var(--v-theme-on-warning-container));
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
}

.month-start-time {
  font-size: 11.5px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
  white-space: nowrap;
}

.month-start-label {
  justify-content: center;
  background: rgba(var(--v-theme-surface-container-high), 0.7);
  font-size: 11.5px;
}

.month-end-label {
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface-variant));
}

.duration-text {
  font-size: 11px;
  letter-spacing: -0.02em;
}

.duration-sub {
  justify-content: flex-end;
  min-height: 18px;
  margin-top: 2px;
  font-size: 10px;
}

.placeholder-dash {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 32px;
  text-align: center;
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.35;
  color: rgb(var(--v-theme-on-surface-variant));
  opacity: 0.55;
}

.col-duration .computed-main {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: 32px;
}

.time-cell {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 32px;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.35;
  color: rgb(var(--v-theme-on-surface));
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.time-cell.is-empty {
  color: rgb(var(--v-theme-on-surface-variant));
  opacity: 0.6;
  font-weight: 500;
}

.time-prefix {
  font-size: inherit;
  font-weight: 700;
  color: rgb(var(--v-theme-primary));
  flex: 0 0 auto;
}

.col-next .next-main {
  height: 32px;
  font-size: 10.5px;
  font-weight: 600;
}

.grade-stack {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  width: 100%;
}

.grade-stack .sc-switch {
  align-self: flex-start;
}

.col-grade .sc-select,
.col-grade .locked-grade,
.grade-stack .sc-select,
.grade-stack .locked-grade {
  width: 100%;
}

.sc-switch {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 18px;
  padding: 0;
  border: 0;
  background: transparent;
  color: rgb(var(--v-theme-on-surface-variant));
  font-family: inherit;
  font-size: 10px;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
}

.sc-switch__track {
  position: relative;
  display: inline-block;
  width: 28px;
  height: 16px;
  flex: 0 0 auto;
  border-radius: 999px;
  border: 1px solid rgb(var(--v-theme-outline-variant));
  background: rgb(var(--v-theme-surface-container-highest));
  transition:
    background 0.16s var(--sc-ease),
    border-color 0.16s var(--sc-ease);
}

.sc-switch__thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: rgb(var(--v-theme-on-surface-variant));
  transition:
    transform 0.16s var(--sc-ease),
    background 0.16s var(--sc-ease);
}

.sc-switch.is-on .sc-switch__track {
  border-color: rgb(var(--v-theme-primary));
  background: rgb(var(--v-theme-primary));
}

.sc-switch.is-on .sc-switch__thumb {
  transform: translateX(12px);
  background: rgb(var(--v-theme-on-primary));
}

.sc-switch:hover .sc-switch__track {
  border-color: rgb(var(--v-theme-primary));
}

.sc-switch:focus-visible {
  outline: 2px solid rgba(var(--v-theme-primary), 0.35);
  outline-offset: 2px;
  border-radius: 6px;
}

.sc-switch__label {
  line-height: 1;
}

.col-final {
  text-align: center;
}

.col-final-th {
  text-align: center !important;
}

.final-switch-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.final-switch-hint {
  justify-content: center;
  font-size: 9px;
}

.final-switch-empty {
  color: rgb(var(--v-theme-on-surface-variant));
  opacity: 0.45;
  font-size: 11px;
}

.sc-input:disabled {
  opacity: 0.68;
  cursor: not-allowed;
}

.col-action {
  text-align: center;
  padding-top: 8px !important;
  padding-right: 8px !important;
}

.row-delete {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 0;
  background: transparent;
  color: rgb(var(--v-theme-on-surface-variant));
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  opacity: 0.55;
  transition:
    background 0.15s var(--sc-ease),
    color 0.15s var(--sc-ease),
    opacity 0.15s var(--sc-ease);
}

.row-delete:hover {
  background: rgb(var(--v-theme-error-container));
  color: rgb(var(--v-theme-error));
  opacity: 1;
}

.schedule-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 42px 20px;
  color: rgb(var(--v-theme-on-surface-variant));
  font-size: 13px;
}

.confirm-card {
  padding: 26px 26px 20px !important;
  background: rgb(var(--v-theme-surface-container-lowest)) !important;
}

.confirm-card__icon {
  width: 46px;
  height: 46px;
  border-radius: 15px;
  display: grid;
  place-items: center;
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
  margin-bottom: 14px;
}

.confirm-card__icon--warn {
  background: rgb(var(--v-theme-error-container));
  color: rgb(var(--v-theme-on-error-container));
}

.confirm-card__title {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
  letter-spacing: -0.015em;
}

.confirm-card__text {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.65;
  color: rgb(var(--v-theme-on-surface-variant));
}

.confirm-card__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 22px;
}

.prompt-card {
  position: relative;
}

.prompt-card__hint {
  margin: 10px 0 0;
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(var(--v-theme-surface-container-high), 0.7);
  color: rgb(var(--v-theme-on-surface-variant));
  font-size: 11.5px;
  line-height: 1.5;
}

.prompt-close {
  position: absolute;
  top: 14px;
  right: 14px;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: rgb(var(--v-theme-on-surface-variant));
  display: inline-grid;
  place-items: center;
  cursor: pointer;
}

.prompt-close:hover {
  background: rgb(var(--v-theme-surface-container-high));
}
</style>
