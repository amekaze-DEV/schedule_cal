<template>
  <div class="month-cal" :class="{ 'month-cal--compact': compact, 'month-cal--full': !compact }">
    <div class="month-cal__head">
      <div class="month-cal__title">
        <button type="button" class="month-cal__label-btn" title="跳转到指定月份" @click="openMonthPicker">
          <span class="month-cal__label">{{ year }}年{{ month }}月</span>
          <v-icon icon="mdi-chevron-down" size="14" />
        </button>
        <span v-if="showYearCoveredHint && !yearCovered" class="month-cal__hint">未收录该年节假日安排</span>
      </div>
      <div class="month-cal__nav">
        <button v-if="calcYear && calcMonth && (calcYear !== year || calcMonth !== month)" class="cal-link" @click="backToCalcMonth">
          回计算月
        </button>
        <button class="cal-icon-btn" title="上个月" aria-label="上个月" @click="shift(-1)">
          <v-icon icon="mdi-chevron-left" size="18" />
        </button>
        <button class="cal-icon-btn" title="下个月" aria-label="下个月" @click="shift(1)">
          <v-icon icon="mdi-chevron-right" size="18" />
        </button>
        <button class="cal-icon-btn" title="跳转到指定月份" aria-label="跳转到指定月份" @click="openMonthPicker">
          <v-icon icon="mdi-calendar-month-outline" size="16" />
        </button>
      </div>
    </div>

    <div class="month-cal__weekdays">
      <span v-for="w in WEEKDAY_SHORT" :key="w" :class="{ 'is-weekend': w === '六' || w === '日' }">{{ w }}</span>
    </div>

    <div class="month-cal__grid">
      <button
        v-for="cell in cells"
        :key="cell.dateKey || 'empty'"
        type="button"
        class="cal-cell"
        :class="cellClass(cell)"
        :disabled="!cell.date"
        :title="cellTitle(cell)"
        @click="onCellClick(cell)"
      >
        <template v-if="cell.date && cell.info">
          <span class="cal-cell__top">
            <span class="cal-cell__day mono">{{ cell.day }}</span>
            <span v-if="cell.info.kind === 'holiday'" class="cal-badge cal-badge--rest">休</span>
            <span v-else-if="cell.info.kind === 'makeup'" class="cal-badge cal-badge--work">班</span>
          </span>
          <span class="cal-cell__lunar">{{ cell.info.lunarLabel }}</span>
          <template v-if="!compact">
            <span class="cal-cell__events">
              <span
                v-for="event in eventsFor(cell).slice(0, 2)"
                :key="event.id"
                class="cal-event"
                :class="`cal-event--${event.tone || 'primary'}`"
              >
                <span class="cal-event__full">{{ event.label }}</span>
                <span class="cal-event__short">{{ event.shortLabel || event.label }}</span>
              </span>
              <span v-if="eventsFor(cell).length > 2" class="cal-more">
                +{{ eventsFor(cell).length - 2 }}
              </span>
            </span>
          </template>
          <span v-else class="cal-cell__dots">
            <span v-for="n in Math.min(eventsFor(cell).length, 3)" :key="n" class="cal-dot" />
          </span>
        </template>
      </button>
    </div>

    <div v-if="compact" class="month-cal__legend">
      <span><i class="legend-swatch legend-swatch--holiday" />法定节假日</span>
      <span><i class="legend-swatch legend-swatch--makeup" />调休上班</span>
      <span><i class="legend-dot" />排产切换</span>
    </div>

    <v-dialog v-model="pickerOpen" max-width="300">
      <div class="cal-picker">
        <div class="cal-picker__head">
          <button type="button" class="cal-icon-btn" title="上一年" @click="pickerYear -= 1">
            <v-icon icon="mdi-chevron-left" size="18" />
          </button>
          <b class="mono">{{ pickerYear }} 年</b>
          <button type="button" class="cal-icon-btn" title="下一年" @click="pickerYear += 1">
            <v-icon icon="mdi-chevron-right" size="18" />
          </button>
        </div>
        <div class="cal-picker__grid">
          <button
            v-for="m in 12"
            :key="m"
            type="button"
            class="cal-picker__month"
            :class="{ 'is-active': pickerYear === year && m === month }"
            @click="pickMonth(m)"
          >
            {{ m }} 月
          </button>
        </div>
      </div>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { getMonthCalendar } from '@/core/holidays'
import { WEEKDAY_SHORT, shiftMonth } from '@/core/datetime'
import { useAppStore } from '@/stores/app'
import type { CalendarCell } from '@/core/types'

export interface CalendarEvent {
  id: string
  label: string
  /** 窄容器下使用的缩写文案，如“切入示例牌号D” */
  shortLabel?: string
  time?: string
  pair?: string
  rowIndex?: number
  tone?: 'primary' | 'warning' | 'error' | 'ok'
}

const props = withDefaults(
  defineProps<{
    year: number
    month: number
    compact?: boolean
    events?: Record<string, CalendarEvent[]>
    selectedKey?: string | null
    calcYear?: number
    calcMonth?: number
    showYearCoveredHint?: boolean
  }>(),
  {
    compact: false,
    events: () => ({}),
    selectedKey: null,
    showYearCoveredHint: true,
  },
)

const emit = defineEmits<{
  (e: 'update:year', value: number): void
  (e: 'update:month', value: number): void
  (e: 'select', payload: { dateKey: string; cell: CalendarCell }): void
}>()

const store = useAppStore()
const today = new Date()
const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`

const cells = computed(() => getMonthCalendar(props.year, props.month, store.settings, today))
const yearCovered = computed(() => store.monthStats.yearCovered || cells.value.some((cell) => cell.info?.yearCovered))

function shift(delta: number): void {
  const next = shiftMonth(props.year, props.month, delta)
  emit('update:year', next.year)
  emit('update:month', next.month)
}

const pickerOpen = ref(false)
const pickerYear = ref(props.year)

/** 月份跳转：标题与日历图标都可打开选择面板 */
function openMonthPicker(): void {
  pickerYear.value = props.year
  pickerOpen.value = true
}

function pickMonth(targetMonth: number): void {
  emit('update:year', pickerYear.value)
  emit('update:month', targetMonth)
  pickerOpen.value = false
}

function backToCalcMonth(): void {
  if (!props.calcYear || !props.calcMonth) return
  emit('update:year', props.calcYear)
  emit('update:month', props.calcMonth)
}

function cellClass(cell: CalendarCell): Record<string, boolean> {
  const info = cell.info
  return {
    'is-outside': !cell.inMonth,
    'is-holiday': info?.kind === 'holiday',
    'is-makeup': info?.kind === 'makeup',
    'is-rest': !!info && !info.isWorkday && info.kind !== 'holiday',
    'is-today': cell.isToday,
    'is-selected': !!cell.dateKey && cell.dateKey === props.selectedKey,
  }
}

function eventsFor(cell: CalendarCell): CalendarEvent[] {
  return cell.dateKey ? (props.events[cell.dateKey] ?? []) : []
}

function cellTitle(cell: CalendarCell): string {
  const info = cell.info
  if (!info) return ''
  const status = info.isWorkday ? (info.kind === 'makeup' ? '调休上班' : '工作日') : (info.holidayName || info.label || '休息日')
  const events = eventsFor(cell)
  const detail = events.length > 0 ? ` · ${events.length} 项排产切换：${events.map((event) => event.label).join('、')}` : ''
  return `${info.month}月${info.day}日 ${info.weekdayText} · ${status}${detail}`
}

function onCellClick(cell: CalendarCell): void {
  if (!cell.date || !cell.dateKey) return
  if (!cell.inMonth) {
    emit('update:year', cell.date.getFullYear())
    emit('update:month', cell.date.getMonth() + 1)
  }
  emit('select', { dateKey: cell.dateKey, cell })
}
</script>

<style scoped>
.month-cal {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.month-cal__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.month-cal__title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.month-cal__label {
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: rgb(var(--v-theme-on-surface));
}

.month-cal__label-btn {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px 6px 2px 2px;
  margin-left: -2px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  transition: background 0.15s var(--sc-ease);
}

.month-cal__label-btn:hover {
  background: rgb(var(--v-theme-on-surface) / 0.07);
}

.month-cal__hint {
  font-size: 10.5px;
  color: rgb(var(--v-theme-warning));
  white-space: nowrap;
}

.month-cal__nav {
  display: flex;
  align-items: center;
  gap: 2px;
}

.cal-link {
  border: 0;
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
  font-size: 11px;
  font-weight: 650;
  padding: 4px 9px;
  border-radius: 999px;
  cursor: pointer;
  margin-right: 4px;
  white-space: nowrap;
}

.cal-link:hover {
  filter: brightness(0.97);
}

.cal-icon-btn {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 0;
  background: transparent;
  color: rgb(var(--v-theme-on-surface-variant));
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  transition: background 0.15s var(--sc-ease);
}

.cal-icon-btn:hover {
  background: rgb(var(--v-theme-on-surface) / 0.07);
  color: rgb(var(--v-theme-on-surface));
}

.month-cal__weekdays {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
  padding: 0 1px;
}

.month-cal__weekdays span {
  text-align: center;
  font-size: 10.5px;
  font-weight: 650;
  color: rgb(var(--v-theme-on-surface-variant));
  padding: 3px 0;
}

.month-cal__weekdays span.is-weekend {
  color: rgb(var(--v-theme-tertiary));
}

.month-cal__grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
}

.cal-cell {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  border: 1.5px solid transparent;
  background: transparent;
  border-radius: 12px;
  padding: 5px 5px 4px;
  cursor: pointer;
  color: rgb(var(--v-theme-on-surface));
  font-family: inherit;
  text-align: left;
  transition:
    background 0.15s var(--sc-ease),
    border-color 0.15s var(--sc-ease),
    transform 0.15s var(--sc-ease);
  min-height: 48px;
  overflow: hidden;
}

.cal-cell:hover {
  background: rgb(var(--v-theme-on-surface) / 0.055);
}

.cal-cell.is-rest {
  background: var(--sc-cal-rest);
  color: rgb(var(--v-theme-on-surface-variant));
}

.cal-cell.is-holiday {
  background: var(--sc-cal-holiday);
  color: var(--sc-cal-holiday-text);
}

.cal-cell.is-makeup {
  background: var(--sc-cal-makeup);
}

.cal-cell.is-outside {
  opacity: 0.34;
}

.cal-cell.is-today {
  border-color: rgb(var(--v-theme-primary));
}

.cal-cell.is-selected {
  border-color: rgb(var(--v-theme-primary));
  box-shadow: 0 0 0 2px rgb(var(--v-theme-primary) / 0.16);
}

.cal-cell__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 2px;
  line-height: 1.1;
}

.cal-cell__day {
  font-size: 13.5px;
  font-weight: 650;
  letter-spacing: -0.02em;
}

.cal-cell__lunar {
  margin-top: 1px;
  font-size: 9px;
  line-height: 1.25;
  color: rgb(var(--v-theme-on-surface-variant));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cal-cell.is-holiday .cal-cell__lunar {
  color: var(--sc-cal-holiday-text);
  opacity: 0.85;
}

.cal-badge {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  border-radius: 5px;
  display: inline-grid;
  place-items: center;
  font-size: 8.5px;
  font-weight: 750;
  line-height: 1;
}

.cal-badge--rest {
  background: rgb(var(--v-theme-error));
  color: rgb(var(--v-theme-on-error));
}

.cal-badge--work {
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}

.cal-cell__dots {
  margin-top: auto;
  display: flex;
  gap: 3px;
  padding-top: 3px;
  min-height: 6px;
}

.cal-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: rgb(var(--v-theme-primary));
}

.cal-cell.is-holiday .cal-dot {
  background: var(--sc-cal-holiday-text);
}

.month-cal__legend {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 2px;
  font-size: 10.5px;
  color: rgb(var(--v-theme-on-surface-variant));
}

.month-cal__legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.legend-swatch {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  display: inline-block;
}

.legend-swatch--holiday {
  background: var(--sc-cal-holiday);
  border: 1px solid rgb(var(--v-theme-error) / 0.35);
}

.legend-swatch--makeup {
  background: var(--sc-cal-makeup);
  border: 1px solid rgb(var(--v-theme-primary) / 0.35);
}

.legend-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: rgb(var(--v-theme-primary));
  display: inline-block;
}

/* ---------- 完整日历模式 ---------- */
.month-cal--full .month-cal__grid {
  gap: 8px;
}

.month-cal--full .cal-cell {
  min-height: 104px;
  padding: 8px 9px 7px;
  border-radius: 16px;
}

.month-cal--full .cal-cell__day {
  font-size: 18px;
}

.month-cal--full .cal-cell__lunar {
  font-size: 11px;
  margin-top: 3px;
}

.month-cal--full .cal-badge {
  width: 19px;
  height: 19px;
  border-radius: 6px;
  font-size: 10px;
}

.month-cal--full .cal-cell__events {
  margin-top: auto;
  padding-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  container-type: inline-size;
}

/* 宽度足够时展示“切出→切入”，不够时退化为“切入xx” */
.cal-event__full {
  display: none;
}

.cal-event__short {
  display: inline;
}

@container (min-width: 86px) {
  .cal-event__full {
    display: inline;
  }

  .cal-event__short {
    display: none;
  }
}

.cal-event {
  display: block;
  font-size: 10px;
  line-height: 1.35;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 6px;
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cal-event--warning {
  background: rgb(var(--v-theme-warning-container));
  color: rgb(var(--v-theme-on-warning-container));
}

.cal-event--error {
  background: rgb(var(--v-theme-error-container));
  color: rgb(var(--v-theme-on-error-container));
}

.cal-event--ok {
  background: rgb(var(--v-theme-success-container));
  color: rgb(var(--v-theme-on-success-container));
}

.cal-more {
  font-size: 9.5px;
  font-weight: 650;
  color: rgb(var(--v-theme-on-surface-variant));
  padding-left: 2px;
}

.cal-picker {
  padding: 14px;
  border-radius: 14px;
  background: rgb(var(--v-theme-surface));
  color: rgb(var(--v-theme-on-surface));
}

.cal-picker__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.cal-picker__grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.cal-picker__month {
  border: 1px solid var(--sc-card-border);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  padding: 7px 0;
  border-radius: 9px;
  cursor: pointer;
  transition: background 0.15s var(--sc-ease);
}

.cal-picker__month:hover {
  background: rgb(var(--v-theme-on-surface) / 0.07);
}

.cal-picker__month.is-active {
  background: rgb(var(--v-theme-primary));
  border-color: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
  font-weight: 700;
}

@media (max-width: 700px) {
  .month-cal--full .cal-cell {
    min-height: 76px;
    padding: 5px;
    border-radius: 12px;
  }

  .month-cal--full .cal-cell__day {
    font-size: 15px;
  }

  .month-cal--full .cal-event {
    font-size: 0;
    height: 5px;
    width: 100%;
    padding: 0;
    border-radius: 999px;
  }

  .month-cal--full .cal-more {
    display: none;
  }
}
</style>
