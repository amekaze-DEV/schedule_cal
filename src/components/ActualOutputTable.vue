<template>
  <div class="md-card actual-card">
    <div class="md-card__header">
      <div>
        <h2 class="md-card__title">实际产量核算</h2>
      </div>
      <div v-if="actualRows.length > 0" class="actual-summary">
        <div class="actual-summary__item">
          <span class="actual-summary__label">总产量</span>
          <span class="actual-summary__value mono">{{ formatNumber(calc.totals.actualTotal) }} <small>t</small></span>
        </div>
        <span class="actual-summary__divider" />
        <div class="actual-summary__item">
          <span class="actual-summary__label">总过渡料</span>
          <span class="actual-summary__value mono">{{ formatNumber(calc.totals.actualTransitionTotal) }} <small>t</small></span>
        </div>
      </div>
    </div>

    <div v-if="actualRows.length === 0" class="actual-empty">
      <v-icon icon="mdi-chart-timeline-variant-shimmer" size="30" />
      <div>暂无排程数据</div>
      <span>选择月初牌号并填写生产时段后，将按月度结算区间自动核算各时段产量。</span>
    </div>

    <div v-else class="actual-table-wrap">
      <table class="actual-table">
        <colgroup>
          <col style="width: 162px" />
          <col style="width: 162px" />
          <col style="width: 70px" />
          <col style="width: 86px" />
          <col style="width: 88px" />
          <col style="width: 74px" />
          <col style="width: 74px" />
          <col style="width: 68px" />
        </colgroup>
        <thead>
          <tr>
            <th>切入时间</th>
            <th>切出时间</th>
            <th>生产牌号</th>
            <th class="th-right">实际生产时长</th>
            <th class="th-right">实际产量</th>
            <th class="th-right">预计过渡料</th>
            <th class="th-right">计划产量</th>
            <th class="th-right">差异</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in actualRows" :key="row.id" :class="`actual-row--${row.kind}`">
            <td>
              <div class="actual-time mono">
                <span v-if="row.isMonthStart" class="actual-time__prefix">月初</span>
                <span>{{ formatDateTimeWithWeekday(row.start) }}</span>
              </div>
            </td>
            <td>
              <div class="actual-time mono">
                <span v-if="row.endAutoMonth" class="actual-time__prefix">月末</span>
                <span>{{ formatDateTimeWithWeekday(row.end) }}</span>
              </div>
            </td>
            <td>
              <div class="actual-grade__text">
                <b>{{ row.gradeName || '—' }}</b>
              </div>
            </td>
            <td class="text-right">
              <div class="actual-num mono">{{ row.runtimeHours.toFixed(2) }} h</div>
              <div class="actual-sub">{{ formatDurationCompact(row.runtimeHours) }}</div>
            </td>
            <td class="text-right">
              <div class="actual-num actual-num--strong mono">{{ formatNumber2(row.actualQty) }}</div>
              <div class="actual-sub">负荷 {{ row.load.toFixed(2) }} t/h</div>
            </td>
            <td class="text-right">
              <div class="actual-num mono">{{ row.transitionQty != null ? formatNumber2(row.transitionQty) : '—' }}</div>
            </td>
            <td class="text-right">
              <div class="actual-num mono">{{ row.plannedQty != null ? formatNumber2(row.plannedQty) : '—' }}</div>
            </td>
            <td class="text-right">
              <div class="actual-num mono" :class="varianceTextClass(row.variance)">{{ formatSigned(row.variance, 1) }}</div>
              <div v-if="row.variance != null && row.plannedQty" class="actual-sub">
                {{ formatPercent(row.variance / row.plannedQty, 1) }}
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  formatDateTimeWithWeekday,
  formatDurationCompact,
  formatNumber,
  formatNumber2,
  formatPercent,
  formatSigned,
} from '@/core/datetime'
import { useAppStore } from '@/stores/app'

const store = useAppStore()
const calc = computed(() => store.calc)
const actualRows = computed(() => calc.value.actualRows)

function varianceTextClass(value: number | null): string {
  if (value == null || Math.abs(value) < 0.0001) return 'variance--flat'
  return value < 0 ? 'variance--down' : 'variance--up'
}
</script>
<style scoped>
.actual-card {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.actual-summary {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.actual-summary__item {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
}

.actual-summary__divider {
  width: 1px;
  height: 18px;
  background: var(--sc-card-border);
}

.actual-summary__label {
  font-size: 11px;
  color: rgb(var(--v-theme-on-surface-variant));
}

.actual-summary__value {
  font-size: 16px;
  font-weight: 750;
  letter-spacing: -0.02em;
  color: rgb(var(--v-theme-on-surface));
}

.actual-summary__value small {
  font-size: 10px;
  font-weight: 600;
  color: rgb(var(--v-theme-on-surface-variant));
}

.actual-table-wrap {
  margin-top: 14px;
  overflow-x: auto;
  border-top: 1px solid var(--sc-card-border);
}

.actual-table {
  width: 100%;
  min-width: 784px;
  border-collapse: collapse;
  table-layout: fixed;
}

.actual-table th {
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

.actual-table th:last-child {
  border-right: none;
}

.actual-table th.th-right {
  text-align: right;
}

.actual-table td {
  padding: 9px 6px;
  border-bottom: 1px solid rgba(var(--v-theme-outline-variant), 0.32);
  border-right: 1px solid rgba(var(--v-theme-outline-variant), 0.32);
  vertical-align: middle;
}

.actual-table td:last-child {
  border-right: none;
}

.actual-table tbody tr:last-child td {
  border-bottom: none;
}

.actual-table tbody tr:hover td {
  background: var(--sc-row-hover);
}

.actual-table tbody tr.actual-row--opening td,
.actual-table tbody tr.actual-row--closing td {
  background: rgba(var(--v-theme-surface-container-low), 0.42);
}

.actual-grade__text {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
  min-width: 0;
}

.actual-grade__text b {
  font-size: 12.5px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.actual-grade__text b.actual-in-name {
  font-weight: 600;
  color: rgb(var(--v-theme-on-surface-variant));
}

.actual-time {
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.35;
  color: rgb(var(--v-theme-on-surface));
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.actual-time__prefix {
  font-size: inherit;
  font-weight: 700;
  color: rgb(var(--v-theme-primary));
  flex: 0 0 auto;
}

.actual-num {
  font-size: 12px;
  font-weight: 600;
  color: rgb(var(--v-theme-on-surface));
  white-space: nowrap;
}

.actual-num--strong {
  font-size: 12.5px;
  font-weight: 750;
}

.actual-sub {
  margin-top: 2px;
  font-size: 9.5px;
  line-height: 1.3;
  color: rgb(var(--v-theme-on-surface-variant));
  white-space: nowrap;
}

.variance--down {
  color: rgb(var(--v-theme-warning));
}

.variance--up {
  color: rgb(var(--v-theme-success));
}

.variance--flat {
  color: rgb(var(--v-theme-on-surface-variant));
}

.actual-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 38px 24px 44px;
  text-align: center;
  color: rgb(var(--v-theme-on-surface-variant));
  font-size: 13px;
}

.actual-empty .v-icon {
  color: rgb(var(--v-theme-primary));
  opacity: 0.75;
}

.actual-empty span {
  font-size: 11.5px;
  max-width: 42ch;
  line-height: 1.55;
}

.actual-foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  flex-wrap: wrap;
  padding: 11px 22px;
  border-top: 1px solid var(--sc-card-border);
  background: rgba(var(--v-theme-surface-container-low), 0.55);
  font-size: 11.5px;
  color: rgb(var(--v-theme-on-surface-variant));
}

.actual-foot__item {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
}

.actual-foot b {
  color: rgb(var(--v-theme-on-surface));
  font-weight: 700;
}

.actual-foot b small {
  font-size: 10px;
  font-weight: 600;
  color: rgb(var(--v-theme-on-surface-variant));
}

.actual-foot .variance--down b {
  color: rgb(var(--v-theme-warning));
}

.actual-foot .variance--up b {
  color: rgb(var(--v-theme-success));
}
</style>
