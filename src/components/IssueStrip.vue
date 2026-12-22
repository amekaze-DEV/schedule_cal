<template>
  <div class="issue-strip" :class="`issue-strip--${tone}`">
    <div class="issue-strip__lead">
      <span class="issue-strip__icon">
        <v-icon :icon="icon" size="20" />
      </span>
      <div class="issue-strip__text">
        <div class="issue-strip__title">{{ headline }}</div>
        <div v-if="subline" class="issue-strip__sub">{{ subline }}</div>
      </div>
    </div>

    <div class="issue-strip__chips">
      <template v-if="calc.issues.length > 0">
        <button
          v-for="issue in visibleIssues"
          :key="issue.id"
          type="button"
          class="issue-chip"
          :class="`issue-chip--${issue.severity}`"
          :title="issue.message"
          @click="$emit('focus-row', issue.rowIndex)"
        >
          <span class="issue-chip__row">第{{ issue.rowIndex + 1 }}行</span>
          <span class="issue-chip__title">{{ issue.title }}</span>
          <span class="issue-chip__msg">{{ shortMessage(issue) }}</span>
        </button>
        <button v-if="calc.issues.length > limit" type="button" class="issue-more" @click="expanded = !expanded">
          {{ expanded ? '收起' : `展开其余 ${calc.issues.length - limit} 项` }}
          <v-icon :icon="expanded ? 'mdi-chevron-up' : 'mdi-chevron-down'" size="15" />
        </button>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { CalcResult, RowIssue } from '@/core/types'

const props = defineProps<{ calc: CalcResult }>()
defineEmits<{ (e: 'focus-row', rowIndex: number): void }>()

const expanded = ref(false)
const limit = 4

const tone = computed(() => {
  if (props.calc.errorCount > 0) return 'error'
  if (props.calc.warningCount > 0) return 'warning'
  if (props.calc.incompleteCount > 0) return 'info'
  return 'ok'
})

const icon = computed(() => {
  if (tone.value === 'error') return 'mdi-shield-alert-outline'
  if (tone.value === 'warning') return 'mdi-alert-circle-outline'
  if (tone.value === 'info') return 'mdi-playlist-edit'
  return 'mdi-shield-check-outline'
})

const headline = computed(() => {
  if (props.calc.problemCount === 0 && props.calc.incompleteCount === 0) return '排程检查通过'
  if (props.calc.problemCount > 0) return `发现 ${props.calc.problemCount} 项排程问题`
  return `排程待完善 · ${props.calc.incompleteCount} 行数据未填完整`
})

const subline = computed(() => {
  const parts: string[] = []
  if (props.calc.errorCount > 0) parts.push(`${props.calc.errorCount} 项冲突`)
  if (props.calc.warningCount > 0) parts.push(`${props.calc.warningCount} 项提醒`)
  if (props.calc.problemCount > 0) parts.push(`${props.calc.problemCount} 项排程问题`)
  if (props.calc.incompleteCount > 0) parts.push(`${props.calc.incompleteCount} 行待完善`)
  return parts.join(' · ')
})

const visibleIssues = computed(() => {
  if (expanded.value) return props.calc.issues
  return props.calc.issues.slice(0, limit)
})

watch(
  () => props.calc.issues.length,
  (len) => {
    if (len <= limit) expanded.value = false
  },
)

function shortMessage(issue: RowIssue): string {
  const text = issue.message
  if (issue.type === 'incomplete') return text.replace(/^待完善：/, '')
  if (issue.type === 'non_workday') return text.replace(/^\d+月\d+日\s+\S+\s+属于/, '')
  if (issue.type === 'non_workhours') return text.replace(/\s*不在工作时段.*$/, '')
  if (issue.type === 'negative') return text.replace(/^禁止顺序\s*/, '')
  return text
}
</script>

<style scoped>
.issue-strip {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  padding: 12px 16px;
  border-radius: 20px;
  border: 1px solid var(--sc-card-border);
  background: rgb(var(--v-theme-surface-container-lowest));
  box-shadow: var(--sc-elev-1);
  margin-bottom: 16px;
}

.issue-strip--ok {
  background: rgb(var(--v-theme-success-container) / 0.55);
  border-color: rgb(var(--v-theme-success) / 0.22);
}

.issue-strip--info {
  background: rgb(var(--v-theme-surface-container-low));
}

.issue-strip--warning {
  background: rgb(var(--v-theme-warning-container) / 0.5);
  border-color: rgb(var(--v-theme-warning) / 0.24);
}

.issue-strip--error {
  background: rgb(var(--v-theme-error-container) / 0.55);
  border-color: rgb(var(--v-theme-error) / 0.26);
}

.issue-strip__lead {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
}

.issue-strip__icon {
  width: 36px;
  height: 36px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  background: rgb(var(--v-theme-surface-container-lowest) / 0.72);
  color: rgb(var(--v-theme-on-surface));
  flex: 0 0 36px;
}

.issue-strip--ok .issue-strip__icon {
  color: rgb(var(--v-theme-success));
}

.issue-strip--warning .issue-strip__icon {
  color: rgb(var(--v-theme-warning));
}

.issue-strip--error .issue-strip__icon {
  color: rgb(var(--v-theme-error));
}

.issue-strip__title {
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: rgb(var(--v-theme-on-surface));
  line-height: 1.3;
}

.issue-strip__sub {
  margin-top: 2px;
  font-size: 11.5px;
  color: rgb(var(--v-theme-on-surface-variant));
  line-height: 1.35;
}

.issue-strip__chips {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  flex: 1;
  min-width: 0;
}

.issue-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  max-width: 100%;
  padding: 0 9px 0 4px;
  border: 0;
  border-radius: 9px;
  background: rgb(var(--v-theme-surface-container-lowest) / 0.85);
  color: rgb(var(--v-theme-on-surface));
  font-family: inherit;
  font-size: 11.5px;
  cursor: pointer;
  transition:
    transform 0.14s var(--sc-ease),
    background 0.14s var(--sc-ease);
  text-align: left;
}

.issue-chip:hover {
  transform: translateY(-1px);
  background: rgb(var(--v-theme-surface-container-lowest));
}

.issue-chip__row {
  flex: 0 0 auto;
  height: 20px;
  padding: 0 6px;
  border-radius: 6px;
  display: inline-grid;
  place-items: center;
  font-size: 10.5px;
  font-weight: 700;
  background: rgb(var(--v-theme-surface-container-high));
  color: rgb(var(--v-theme-on-surface-variant));
}

.issue-chip--error .issue-chip__row {
  background: rgb(var(--v-theme-error));
  color: rgb(var(--v-theme-on-error));
}

.issue-chip--warning .issue-chip__row {
  background: rgb(var(--v-theme-warning));
  color: rgb(var(--v-theme-on-warning));
}

.issue-chip__title {
  font-weight: 700;
  white-space: nowrap;
}

.issue-chip__msg {
  color: rgb(var(--v-theme-on-surface-variant));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 230px;
}

.issue-more {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border: 0;
  background: transparent;
  color: rgb(var(--v-theme-primary));
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 650;
  cursor: pointer;
  padding: 4px 6px;
  border-radius: 8px;
}

.issue-more:hover {
  background: rgb(var(--v-theme-primary) / 0.08);
}
</style>
