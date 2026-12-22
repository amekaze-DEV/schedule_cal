<template>
  <div class="page calculator-page">
    <ScheduleContextBar @export="handleExport" />

    <IssueStrip :calc="calc" @focus-row="focusRow" />

    <ScheduleTable :highlight-index="highlightIndex" />

    <section class="bottom-grid">
      <ActualOutputTable />

      <div class="md-card calendar-card">
        <div class="md-card__header">
          <h2 class="md-card__title">工作日历</h2>
          <router-link to="/calendar" class="cal-full-link">
            完整日历
            <v-icon icon="mdi-arrow-top-right" size="15" />
          </router-link>
        </div>
        <div class="md-card__body calendar-body">
          <MonthCalendar
            :year="calYear"
            :month="calMonth"
            compact
            :events="monthEvents"
            :selected-key="selectedDayKey"
            :calc-year="store.ui.year"
            :calc-month="store.ui.month"
            @update:year="onCalYearUpdate"
            @update:month="onCalMonthUpdate"
            @select="onSelectDay"
          />

          <div v-if="selectedDay" class="day-detail">
            <div class="day-detail__head">
              <div class="day-detail__date">
                <b>{{ selectedDay.month }}月{{ selectedDay.day }}日</b>
                <span>{{ selectedDay.weekdayText }}</span>
              </div>
              <span class="sc-chip" :class="selectedDay.isWorkday ? 'sc-chip--ok' : 'sc-chip--warning'">
                {{ selectedDayStatus }}
              </span>
            </div>
            <div class="day-detail__meta">
              {{ selectedDay.lunarFull }}
              <template v-if="selectedDay.holidayName"> · {{ selectedDay.holidayName }}</template>
              <template v-else-if="selectedDay.kind === 'makeup' && selectedDay.label"> · {{ selectedDay.label }}</template>
            </div>
            <div v-if="selectedDayEvents.length > 0" class="day-detail__events">
              <button
                v-for="event in selectedDayEvents"
                :key="event.id"
                type="button"
                class="day-event"
                :class="{ 'is-clickable': event.rowIndex != null }"
                @click="event.rowIndex != null && focusRow(event.rowIndex)"
              >
                <span class="day-event__time mono">{{ event.time }}</span>
                <span class="day-event__pair">{{ event.pair || event.label }}</span>
                <v-icon v-if="event.rowIndex != null" icon="mdi-arrow-top-right" size="13" />
              </button>
            </div>
            <div v-else class="day-detail__empty">当日无牌号切换安排</div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import ActualOutputTable from '@/components/ActualOutputTable.vue'
import IssueStrip from '@/components/IssueStrip.vue'
import MonthCalendar, { type CalendarEvent } from '@/components/MonthCalendar.vue'
import ScheduleContextBar from '@/components/ScheduleContextBar.vue'
import ScheduleTable from '@/components/ScheduleTable.vue'
import { pad2, parseDateKey, toDateKey } from '@/core/datetime'
import { getDayInfo } from '@/core/holidays'
import { buildSwitchPair } from '@/core/schedule'
import { useAppStore } from '@/stores/app'

const store = useAppStore()
const calc = computed(() => store.calc)
const highlightIndex = ref<number | null>(null)
let highlightTimer: ReturnType<typeof setTimeout> | null = null

const calYear = ref(store.ui.year)
const calMonth = ref(store.ui.month)
const selectedDayKey = ref<string | null>(null)

function defaultSelectedKey(year: number, month: number): string {
  const hit = calc.value.rows.find(
    (row) => row.endDate && !row.isMonthEnd && row.endDate.getFullYear() === year && row.endDate.getMonth() + 1 === month,
  )
  if (hit?.endDate) return toDateKey(hit.endDate)
  return `${year}-${pad2(month)}-01`
}

watch(
  () => [store.ui.year, store.ui.month] as const,
  ([year, month]) => {
    // 计算月份变化时，日历自动切换到该月份
    calYear.value = year
    calMonth.value = month
    selectedDayKey.value = defaultSelectedKey(year, month)
  },
  { immediate: true },
)

watch(
  () => store.ui.deviceId,
  () => {
    selectedDayKey.value = defaultSelectedKey(calYear.value, calMonth.value)
  },
)

function onCalYearUpdate(year: number): void {
  calYear.value = year
  selectedDayKey.value = defaultSelectedKey(year, calMonth.value)
}

function onCalMonthUpdate(month: number): void {
  calMonth.value = month
  selectedDayKey.value = defaultSelectedKey(calYear.value, month)
}

function onSelectDay(payload: { dateKey: string }): void {
  selectedDayKey.value = payload.dateKey
}

const monthEvents = computed<Record<string, CalendarEvent[]>>(() => {
  const map: Record<string, CalendarEvent[]> = {}
  calc.value.rows.forEach((row, index) => {
    if (!row.endDate || row.isMonthEnd) return
    const key = toDateKey(row.endDate)
    const time = `${pad2(row.endDate.getHours())}:${pad2(row.endDate.getMinutes())}`
    const pair = buildSwitchPair(row.gradeName, calc.value.rows[index + 1]?.gradeName)
    const tone = row.status === 'error' ? 'error' : row.status === 'warning' ? 'warning' : 'primary'
    const list = map[key] ?? []
    list.push({
      id: `row-${row.index}`,
      label: `${time} ${pair.full}`,
      shortLabel: pair.short,
      time,
      pair: pair.full,
      tone,
      rowIndex: row.index,
    })
    map[key] = list
  })
  return map
})

const selectedDay = computed(() => {
  if (!selectedDayKey.value) return null
  return getDayInfo(parseDateKey(selectedDayKey.value), store.settings)
})

const selectedDayEvents = computed(() => {
  if (!selectedDayKey.value) return []
  return monthEvents.value[selectedDayKey.value] ?? []
})

const selectedDayStatus = computed(() => {
  const info = selectedDay.value
  if (!info) return ''
  if (info.isWorkday) return info.kind === 'makeup' ? '调休上班' : '工作日'
  if (info.kind === 'holiday') return info.holidayName || '法定节假日'
  return info.label || '休息日'
})

function focusRow(index: number): void {
  highlightIndex.value = index
  if (highlightTimer) clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => {
    highlightIndex.value = null
    highlightTimer = null
  }, 3400)
}

onBeforeUnmount(() => {
  if (highlightTimer) clearTimeout(highlightTimer)
})

async function handleExport(): Promise<void> {
  const result = await store.exportXlsxCurrent()
  if (result.canceled) return
  if (result.error) {
    store.notify(result.error, 'error')
    return
  }
  store.notify(result.filePath ? `已导出 XLSX：${result.filePath}` : '已导出 XLSX', 'success')
}
</script>

<style scoped>
.bottom-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 344px;
  gap: 16px;
  align-items: stretch;
}

.calendar-card {
  display: flex;
  flex-direction: column;
}

.calendar-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-top: 14px;
}

.cal-full-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 28px;
  padding: 0 9px;
  border-radius: 999px;
  background: rgb(var(--v-theme-primary-container) / 0.7);
  color: rgb(var(--v-theme-on-primary-container));
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
  transition: background 0.15s var(--sc-ease);
}

.cal-full-link:hover {
  background: rgb(var(--v-theme-primary-container));
}

.day-detail {
  border-top: 1px solid var(--sc-card-border);
  padding-top: 12px;
}

.day-detail__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.day-detail__date {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.day-detail__date b {
  font-size: 14px;
  font-weight: 750;
  letter-spacing: -0.01em;
}

.day-detail__date span {
  font-size: 11.5px;
  color: rgb(var(--v-theme-on-surface-variant));
}

.day-detail__meta {
  margin-top: 3px;
  font-size: 11px;
  color: rgb(var(--v-theme-on-surface-variant));
}

.day-detail__events {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 9px;
}

.day-event {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 6px 8px;
  border: 0;
  border-radius: 9px;
  background: rgb(var(--v-theme-surface-container-low));
  color: rgb(var(--v-theme-on-surface));
  font-family: inherit;
  font-size: 11.5px;
  text-align: left;
}

.day-event.is-clickable {
  cursor: pointer;
  transition: background 0.15s var(--sc-ease);
}

.day-event.is-clickable:hover {
  background: rgb(var(--v-theme-primary-container) / 0.55);
}

.day-event__time {
  font-size: 11px;
  font-weight: 700;
  color: rgb(var(--v-theme-primary));
  flex: 0 0 auto;
}

.day-event__pair {
  flex: 1;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.day-event .v-icon {
  color: rgb(var(--v-theme-on-surface-variant));
}

.day-detail__empty {
  margin-top: 8px;
  font-size: 11.5px;
  color: rgb(var(--v-theme-on-surface-variant));
  padding: 7px 9px;
  border-radius: 9px;
  background: rgb(var(--v-theme-surface-container-low) / 0.6);
}

@media (max-width: 1240px) {
  .bottom-grid {
    grid-template-columns: minmax(0, 1fr) 320px;
  }
}

@media (max-width: 1020px) {
  .bottom-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
