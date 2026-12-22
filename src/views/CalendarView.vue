<template>
  <div class="page calendar-page">
    <header class="page-head">
      <div>
        <div class="eyebrow">Work Calendar</div>
        <h1 class="page-title">工作日历</h1>
      </div>
      <div class="page-head__actions">
        <v-btn variant="tonal" color="primary" prepend-icon="mdi-calendar-refresh-outline" @click="backToCalcMonth">
          回到计算月
        </v-btn>
        <v-btn variant="outlined" prepend-icon="mdi-calendar-today-outline" @click="goToday">今天</v-btn>
      </div>
    </header>

    <div class="calendar-layout">
      <section class="md-card calendar-main">
        <div class="md-card__header">
          <div>
            <h2 class="md-card__title">月度排产日历</h2>
            <p class="md-card__subtitle">
              {{ viewYear }}年{{ viewMonth }}月 · 共 {{ monthEventsCount }} 项牌号切换安排
              <template v-if="viewYear !== store.ui.year || viewMonth !== store.ui.month">
                · 当前计算月为 {{ store.ui.year }}年{{ store.ui.month }}月
              </template>
            </p>
          </div>
          <div class="calendar-legend">
            <span><i class="legend-badge legend-badge--rest">休</i> 法定节假日</span>
            <span><i class="legend-badge legend-badge--work">班</i> 调休上班</span>
            <span><i class="legend-dot" /> 排产切换</span>
          </div>
        </div>
        <div class="md-card__body calendar-main__body">
          <MonthCalendar
            :year="viewYear"
            :month="viewMonth"
            :events="monthEvents"
            :selected-key="selectedKey"
            :calc-year="store.ui.year"
            :calc-month="store.ui.month"
            @update:year="onYearUpdate"
            @update:month="onMonthUpdate"
            @select="onSelectDay"
          />
        </div>
      </section>

      <aside class="calendar-side">
        <section class="md-card stats-card">
          <div class="stats-card__head">
            <div>
              <div class="stats-card__label">本月工作日</div>
              <div class="stats-card__big mono">{{ stats.workdays }}<small>天</small></div>
            </div>
            <div class="stats-card__ring" :style="{ '--pct': workdayPercent }">
              <span class="mono">{{ Math.round(workdayPercent) }}%</span>
            </div>
          </div>
          <div class="stats-card__grid">
            <div class="stat-box">
              <span class="stat-box__label">休息日</span>
              <b class="mono">{{ stats.restDays }}</b>
            </div>
            <div class="stat-box">
              <span class="stat-box__label">法定节假日</span>
              <b class="mono">{{ stats.holidays }}</b>
            </div>
            <div class="stat-box">
              <span class="stat-box__label">调休上班</span>
              <b class="mono">{{ stats.makeupWorkdays }}</b>
            </div>
            <div class="stat-box">
              <span class="stat-box__label">本月天数</span>
              <b class="mono">{{ stats.totalDays }}</b>
            </div>
          </div>
          <div class="stats-card__bar" aria-hidden="true">
            <span class="stats-card__bar-work" :style="{ width: `${workdayPercent}%` }" />
          </div>
          <div class="stats-card__foot">
            {{ viewYear }}年{{ viewMonth }}月 · 工作日 {{ stats.workdays }} 天 / 共 {{ stats.totalDays }} 天
          </div>
          <div class="stats-card__sync" :class="holidayYearMeta.covered ? 'is-ok' : 'is-pending'">
            <v-icon :icon="holidayYearMeta.covered ? 'mdi-check-decagram-outline' : 'mdi-alert-decagram-outline'" size="15" />
            <span>{{ viewYear }} 年工作日信息{{ holidayYearMeta.covered ? '已同步' : '未同步' }}</span>
            <small>{{ holidaySyncDetail }}</small>
          </div>
        </section>

        <section v-if="selectedDay" class="md-card day-card">
          <div class="day-card__head">
            <div>
              <div class="day-card__date">{{ selectedDay.month }}月{{ selectedDay.day }}日</div>
              <div class="day-card__weekday">{{ selectedDay.weekdayText }} · {{ selectedDay.lunarFull }}</div>
            </div>
            <span class="sc-chip" :class="selectedDay.isWorkday ? 'sc-chip--ok' : 'sc-chip--warning'">
              {{ selectedDayStatus }}
            </span>
          </div>
          <div class="day-card__notes">
            <span v-if="selectedDay.holidayName" class="sc-chip sc-chip--warning">{{ selectedDay.holidayName }}（法定节假日）</span>
            <span v-else-if="selectedDay.kind === 'makeup'" class="sc-chip sc-chip--primary">{{ selectedDay.label || '调休上班' }}</span>
            <span v-else-if="!selectedDay.isWorkday" class="sc-chip sc-chip--info">{{ selectedDay.label || '休息日' }}</span>
            <span v-else class="sc-chip sc-chip--ok">正常工作日</span>
            <span v-if="selectedDay.solarTerm" class="sc-chip sc-chip--info">{{ selectedDay.solarTerm }}</span>
            <span v-for="festival in selectedDay.festivals" :key="festival" class="sc-chip sc-chip--tertiary">{{ festival }}</span>
          </div>
          <div class="day-card__section-title">当日排产切换</div>
          <div v-if="selectedEvents.length > 0" class="day-card__events">
            <button
              v-for="event in selectedEvents"
              :key="event.id"
              type="button"
              class="day-card__event"
              :title="`在排产计算中查看 ${event.deviceName} · ${event.scheduleYear}年${event.scheduleMonth}月`"
              @click="openInCalculator(event)"
            >
              <span class="day-card__event-time mono">{{ event.time }}</span>
              <span class="day-card__event-body">
                <b>{{ event.pair }}</b>
                <small>{{ event.deviceName }}</small>
              </span>
              <v-icon icon="mdi-arrow-top-right" size="15" />
            </button>
          </div>
          <div v-else class="day-card__empty">当日没有牌号切换安排</div>
        </section>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import MonthCalendar, { type CalendarEvent } from '@/components/MonthCalendar.vue'
import { calculateSchedule } from '@/core/calc'
import { resolveInheritedMonthStartGradeId, buildSwitchPair } from '@/core/schedule'
import { pad2, parseDateKey, toDateKey } from '@/core/datetime'
import { getDayInfo, getHolidayYearMeta, getMonthStats } from '@/core/holidays'
import { formatDateTimeFull } from '@/core/datetime'
import { holidaySyncState } from '@/services/holiday-sync'
import { useAppStore } from '@/stores/app'
import type { RowStatus } from '@/core/types'

interface DetailEvent extends CalendarEvent {
  deviceId: string
  deviceName: string
  scheduleYear: number
  scheduleMonth: number
  status: RowStatus
}

const store = useAppStore()
const router = useRouter()

const viewYear = ref(store.ui.year)
const viewMonth = ref(store.ui.month)
const selectedKey = ref<string | null>(null)

const stats = computed(() => getMonthStats(viewYear.value, viewMonth.value, store.settings))

const workdayPercent = computed(() => (stats.value.totalDays > 0 ? (stats.value.workdays / stats.value.totalDays) * 100 : 0))

const holidayYearMeta = computed(() => {
  const year = viewYear.value
  const coveredYears = holidaySyncState.coveredYears
  const meta = getHolidayYearMeta(year)
  return { ...meta, covered: meta.covered && coveredYears.includes(year) }
})

const holidaySyncDetail = computed(() => {
  const meta = holidayYearMeta.value
  if (!meta.covered) return meta.source
  const updated = meta.updatedAt ? formatDateTimeFull(new Date(meta.updatedAt)) : ''
  return [meta.source, updated].filter(Boolean).join(' · ')
})

/** 汇总全部装置、全部月份的切换安排，按日期分组 */
const allEventsByDate = computed<Record<string, DetailEvent[]>>(() => {
  const map: Record<string, DetailEvent[]> = {}
  for (const [key, schedule] of Object.entries(store.data.schedules)) {
    const sep = key.indexOf('::')
    if (sep < 0) continue
    const deviceId = key.slice(0, sep)
    const monthPart = key.slice(sep + 2)
    const [yearText, monthText] = monthPart.split('-')
    const scheduleYear = Number(yearText)
    const scheduleMonth = Number(monthText)
    const device = store.data.devices.find((item) => item.id === deviceId)
    if (!device) continue
    if (!Number.isFinite(scheduleYear) || !Number.isFinite(scheduleMonth)) continue
    if (!schedule.rows.some((row) => row.endTime != null || row.gradeId != null || row.plannedQty != null || row.load != null)) continue
    const calc = calculateSchedule(schedule.rows, {
      year: scheduleYear,
      month: scheduleMonth,
      monthStartMode: schedule.monthStartMode,
      inheritedGradeId: resolveInheritedMonthStartGradeId(store.data.schedules, deviceId, scheduleYear, scheduleMonth),
      monthStartGradeId: schedule.monthStartGradeId,
      settings: store.settings,
      grades: store.grades,
      transitions: store.transitions,
      negativeList: store.negativeList,
    })
    calc.rows.forEach((row, index) => {
      if (!row.endDate || row.isMonthEnd) return
      const dateKey = toDateKey(row.endDate)
      const time = `${pad2(row.endDate.getHours())}:${pad2(row.endDate.getMinutes())}`
      const pair = buildSwitchPair(row.gradeName, calc.rows[index + 1]?.gradeName)
      const tone = row.status === 'error' ? 'error' : row.status === 'warning' ? 'warning' : 'primary'
      const list = map[dateKey] ?? []
      list.push({
        id: `${key}-${row.index}`,
        label: pair.full,
        shortLabel: pair.short,
        time,
        pair: pair.full,
        tone,
        status: row.status,
        deviceId,
        deviceName: device.name,
        scheduleYear,
        scheduleMonth,
      })
      map[dateKey] = list
    })
  }
  for (const list of Object.values(map)) {
    list.sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.deviceName.localeCompare(b.deviceName, 'zh-CN'))
  }
  return map
})

const monthPrefix = computed(() => `${viewYear.value}-${pad2(viewMonth.value)}-`)

const monthEvents = computed<Record<string, DetailEvent[]>>(() => {
  const result: Record<string, DetailEvent[]> = {}
  for (const [dateKey, list] of Object.entries(allEventsByDate.value)) {
    if (dateKey.startsWith(monthPrefix.value)) result[dateKey] = list
  }
  return result
})

const monthEventsCount = computed(() => Object.values(monthEvents.value).reduce((sum, list) => sum + list.length, 0))

const selectedEvents = computed<DetailEvent[]>(() => {
  if (!selectedKey.value) return []
  return allEventsByDate.value[selectedKey.value] ?? []
})

const selectedDay = computed(() => {
  if (!selectedKey.value) return null
  return getDayInfo(parseDateKey(selectedKey.value), store.settings)
})

const selectedDayStatus = computed(() => {
  const info = selectedDay.value
  if (!info) return ''
  if (info.isWorkday) return info.kind === 'makeup' ? '调休上班' : '工作日'
  if (info.kind === 'holiday') return info.holidayName || '法定节假日'
  return info.label || '休息日'
})

function defaultSelectedKey(year: number, month: number): string {
  const prefix = `${year}-${pad2(month)}-`
  const keys = Object.keys(allEventsByDate.value)
    .filter((key) => key.startsWith(prefix))
    .sort()
  return keys[0] ?? `${prefix}01`
}

watch(
  () => [store.ui.year, store.ui.month] as const,
  ([year, month]) => {
    // 计算月份变化时自动切换日历月份
    viewYear.value = year
    viewMonth.value = month
    selectedKey.value = defaultSelectedKey(year, month)
  },
  { immediate: true },
)

function onYearUpdate(year: number): void {
  viewYear.value = year
  selectedKey.value = defaultSelectedKey(year, viewMonth.value)
}

function onMonthUpdate(month: number): void {
  viewMonth.value = month
  selectedKey.value = defaultSelectedKey(viewYear.value, month)
}

function onSelectDay(payload: { dateKey: string }): void {
  selectedKey.value = payload.dateKey
}

function backToCalcMonth(): void {
  viewYear.value = store.ui.year
  viewMonth.value = store.ui.month
  selectedKey.value = defaultSelectedKey(viewYear.value, viewMonth.value)
}

function goToday(): void {
  const now = new Date()
  viewYear.value = now.getFullYear()
  viewMonth.value = now.getMonth() + 1
  selectedKey.value = toDateKey(now)
}

function openInCalculator(event: DetailEvent): void {
  store.setDevice(event.deviceId)
  store.setMonth(event.scheduleYear, event.scheduleMonth)
  void router.push('/calculator')
}
</script>

<style scoped>
.calendar-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
  gap: 16px;
  align-items: start;
}

.calendar-main__body {
  padding-top: 14px;
}

.calendar-legend {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 10.5px;
  color: rgb(var(--v-theme-on-surface-variant));
}

.calendar-legend span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.legend-badge {
  width: 16px;
  height: 16px;
  border-radius: 5px;
  display: inline-grid;
  place-items: center;
  font-style: normal;
  font-size: 9px;
  font-weight: 750;
}

.legend-badge--rest {
  background: rgb(var(--v-theme-error));
  color: rgb(var(--v-theme-on-error));
}

.legend-badge--work {
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}

.legend-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgb(var(--v-theme-primary));
  display: inline-block;
}

.calendar-side {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.stats-card {
  padding: 18px 18px 16px;
}

.stats-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.stats-card__label {
  font-size: 11.5px;
  font-weight: 650;
  color: rgb(var(--v-theme-on-surface-variant));
}

.stats-card__big {
  margin-top: 4px;
  font-size: 34px;
  font-weight: 750;
  letter-spacing: -0.04em;
  line-height: 1;
  color: rgb(var(--v-theme-on-surface));
}

.stats-card__big small {
  margin-left: 4px;
  font-family: var(--sc-font-sans);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0;
  color: rgb(var(--v-theme-on-surface-variant));
}

.stats-card__ring {
  width: 58px;
  height: 58px;
  flex: 0 0 58px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: conic-gradient(rgb(var(--v-theme-primary)) calc(var(--pct) * 1%), rgb(var(--v-theme-surface-container-high)) 0);
  position: relative;
}

.stats-card__ring::before {
  content: '';
  position: absolute;
  inset: 6px;
  border-radius: 50%;
  background: rgb(var(--v-theme-surface-container-lowest));
}

.stats-card__ring span {
  position: relative;
  z-index: 1;
  font-size: 11px;
  font-weight: 750;
  color: rgb(var(--v-theme-on-surface));
}

.stats-card__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
  margin-top: 14px;
}

.stat-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 12px;
  background: rgb(var(--v-theme-surface-container-low));
}

.stat-box__label {
  font-size: 10.5px;
  color: rgb(var(--v-theme-on-surface-variant));
}

.stat-box b {
  font-size: 14px;
  font-weight: 750;
  color: rgb(var(--v-theme-on-surface));
}

.stats-card__bar {
  height: 6px;
  border-radius: 999px;
  background: rgb(var(--v-theme-surface-container-high));
  margin-top: 13px;
  overflow: hidden;
}

.stats-card__bar-work {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, rgb(var(--v-theme-primary)), rgb(var(--v-theme-secondary)));
  transition: width 0.3s var(--sc-ease);
}

.stats-card__foot {
  margin-top: 7px;
  font-size: 10.5px;
  color: rgb(var(--v-theme-on-surface-variant));
}

.stats-card__sync {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 650;
  line-height: 1.45;
}

.stats-card__sync small {
  font-size: 10px;
  font-weight: 500;
  opacity: 0.85;
  overflow-wrap: anywhere;
}

.stats-card__sync.is-ok {
  background: rgb(var(--v-theme-success-container) / 0.65);
  color: rgb(var(--v-theme-on-success-container));
}

.stats-card__sync.is-pending {
  background: rgb(var(--v-theme-warning-container) / 0.7);
  color: rgb(var(--v-theme-on-warning-container));
}

.day-card {
  padding: 18px;
}

.day-card__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.day-card__date {
  font-size: 20px;
  font-weight: 750;
  letter-spacing: -0.025em;
  line-height: 1.15;
}

.day-card__weekday {
  margin-top: 3px;
  font-size: 11.5px;
  color: rgb(var(--v-theme-on-surface-variant));
}

.day-card__notes {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 12px;
}

.day-card__section-title {
  margin-top: 15px;
  padding-top: 12px;
  border-top: 1px solid var(--sc-card-border);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: rgb(var(--v-theme-on-surface-variant));
}

.day-card__events {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
}

.day-card__event {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 9px;
  border: 0;
  border-radius: 12px;
  background: rgb(var(--v-theme-surface-container-low));
  color: rgb(var(--v-theme-on-surface));
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background 0.15s var(--sc-ease),
    transform 0.15s var(--sc-ease);
}

.day-card__event:hover {
  background: rgb(var(--v-theme-primary-container) / 0.58);
  transform: translateY(-1px);
}

.day-card__event-time {
  font-size: 12px;
  font-weight: 750;
  color: rgb(var(--v-theme-primary));
  flex: 0 0 auto;
}

.day-card__event-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}

.day-card__event-body b {
  font-size: 12px;
  font-weight: 650;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.day-card__event-body small {
  font-size: 10.5px;
  color: rgb(var(--v-theme-on-surface-variant));
}

.day-card__event .v-icon {
  color: rgb(var(--v-theme-on-surface-variant));
  flex: 0 0 auto;
}

.day-card__empty {
  margin-top: 8px;
  padding: 9px 10px;
  border-radius: 11px;
  background: rgb(var(--v-theme-surface-container-low) / 0.7);
  font-size: 11.5px;
  color: rgb(var(--v-theme-on-surface-variant));
}

@media (max-width: 1120px) {
  .calendar-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .calendar-side {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }
}

@media (max-width: 680px) {
  .calendar-side {
    grid-template-columns: minmax(0, 1fr);
  }

  .calendar-legend {
    display: none;
  }
}
</style>
