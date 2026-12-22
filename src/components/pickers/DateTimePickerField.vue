<template>
  <v-menu v-model="open" :close-on-content-click="false" location="bottom start" offset="6" :disabled="disabled">
    <template #activator="{ props: activatorProps }">
      <button
        type="button"
        v-bind="{ ...$attrs, ...activatorProps }"
        class="picker-trigger"
        :class="{ 'is-invalid': invalid || !!rangeError, 'is-empty': !modelValue }"
        :disabled="disabled"
        :title="title || placeholder"
      >
        <span class="picker-trigger__text mono">{{ displayText || placeholder }}</span>
        <v-icon icon="mdi-calendar-clock-outline" size="16" />
      </button>
    </template>

    <div class="picker-panel">
      <div class="picker-panel__head">
        <span class="picker-panel__label">选择日期与时间</span>
        <span class="picker-panel__value mono">{{ draftLabel || '请选择' }}</span>
      </div>

      <v-date-picker
        :model-value="draftDate"
        hide-header
        :show-adjacent-months="true"
        :first-day-of-week="1"
        :min="pickerMinDate"
        :max="pickerMaxDate"
        color="primary"
        elevation="0"
        @update:model-value="onDatePicked"
      />

      <div class="picker-time-row">
        <span class="picker-time-row__label">
          <v-icon icon="mdi-clock-outline" size="16" />
          时间
        </span>
        <div class="picker-wheels">
          <div class="picker-wheel-col">
            <span class="picker-wheel-caption">时</span>
            <WheelSelect
              :model-value="draftHour"
              :options="hourOptions"
              label="小时"
              @update:model-value="onHourChange"
            />
          </div>
          <span class="picker-colon">:</span>
          <div class="picker-wheel-col">
            <span class="picker-wheel-caption">分</span>
            <WheelSelect
              :model-value="draftMinute"
              :options="minuteOptions"
              label="分钟"
              @update:model-value="onMinuteChange"
            />
          </div>
        </div>
      </div>

      <div v-if="rangeError" class="picker-error">{{ rangeError }}</div>

      <div class="picker-panel__actions">
        <v-btn variant="text" size="small" :disabled="!modelValue" @click="clearValue">清空</v-btn>
        <span class="grow" />
        <v-btn variant="text" size="small" @click="open = false">取消</v-btn>
        <v-btn variant="flat" color="primary" size="small" :disabled="!draftDate || !!rangeError" @click="confirm">确定</v-btn>
      </div>
    </div>
  </v-menu>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { getWeekday, weekdayName } from '@/core/datetime'
import WheelSelect from '@/components/pickers/WheelSelect.vue'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    modelValue: string | null
    placeholder?: string
    invalid?: boolean
    title?: string
    disabled?: boolean
    fallback?: string | null
    min?: string | null
    max?: string | null
    showWeekday?: boolean
  }>(),
  {
    placeholder: '选择切换时间',
    invalid: false,
    title: '',
    disabled: false,
    fallback: null,
    min: null,
    max: null,
    showWeekday: false,
  },
)

const emit = defineEmits<{ (e: 'update:modelValue', value: string | null): void }>()

interface DateTimeParts {
  date: Date
  hour: string
  minute: string
  time: Date
}

interface WheelOption {
  label: string
  value: string
  disabled?: boolean
}

const hours = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'))
const minutes = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'))

const open = ref(false)
const draftDate = ref<Date | null>(null)
const draftHour = ref('08')
const draftMinute = ref('00')

const pad2 = (value: number): string => String(value).padStart(2, '0')

function formatDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function parseDateTime(value: string | null | undefined): DateTimeParts | null {
  if (!value) return null
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  if (Number.isNaN(date.getTime())) return null
  const hour = Number(match[4])
  const minute = Number(match[5])
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null
  const time = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute, 0, 0)
  return { date, hour: pad2(hour), minute: pad2(minute), time }
}

function normalizeDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate())
  }
  if (Array.isArray(value)) return normalizeDate(value[0])
  if (typeof value === 'string') {
    const parsed = parseDateTime(value)
    if (parsed) return parsed.date
    const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
  }
  return null
}

function sameDay(a: Date | null | undefined, b: Date | null | undefined): boolean {
  if (!a || !b) return false
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function formatParts(parts: DateTimeParts): string {
  return `${formatDate(parts.date)} ${parts.hour}:${parts.minute}`
}

const minParts = computed(() => parseDateTime(props.min))
const maxParts = computed(() => parseDateTime(props.max))

const pickerMinDate = computed(() => minParts.value?.date ?? undefined)
const pickerMaxDate = computed(() => maxParts.value?.date ?? undefined)

const displayText = computed(() => {
  const parsed = parseDateTime(props.modelValue)
  if (!parsed) return ''
  const base = formatParts(parsed)
  return props.showWeekday ? `${base} ${weekdayName(getWeekday(parsed.date))}` : base
})

const draftLabel = computed(() => {
  if (!draftDate.value) return ''
  return `${formatDate(draftDate.value)} ${draftHour.value}:${draftMinute.value}`
})

const bounds = computed(() => {
  const date = draftDate.value
  const min = minParts.value
  const max = maxParts.value
  return {
    lower: date && min && sameDay(date, min.date) ? min : null,
    upper: date && max && sameDay(date, max.date) ? max : null,
  }
})

const hourOptions = computed<WheelOption[]>(() => {
  const { lower, upper } = bounds.value
  const minHour = lower ? Number(lower.hour) : 0
  const maxHour = upper ? Number(upper.hour) : 23
  return hours.map((hour) => ({
    label: hour,
    value: hour,
    disabled: Number(hour) < minHour || Number(hour) > maxHour,
  }))
})

const minuteOptions = computed<WheelOption[]>(() => {
  const { lower, upper } = bounds.value
  const hour = Number(draftHour.value)
  const minMinute = lower && hour === Number(lower.hour) ? Number(lower.minute) : 0
  const maxMinute = upper && hour === Number(upper.hour) ? Number(upper.minute) : 59
  return minutes.map((minute) => ({
    label: minute,
    value: minute,
    disabled: Number(minute) < minMinute || Number(minute) > maxMinute,
  }))
})

const draftTime = computed(() => {
  if (!draftDate.value) return null
  return new Date(
    draftDate.value.getFullYear(),
    draftDate.value.getMonth(),
    draftDate.value.getDate(),
    Number(draftHour.value),
    Number(draftMinute.value),
    0,
    0,
  )
})

const rangeError = computed(() => {
  const current = draftTime.value
  if (!current) return ''
  if (minParts.value && current.getTime() < minParts.value.time.getTime()) {
    return `不能早于 ${formatParts(minParts.value)}`
  }
  if (maxParts.value && current.getTime() > maxParts.value.time.getTime()) {
    return `不能晚于 ${formatParts(maxParts.value)}`
  }
  return ''
})

function clampDraft(): void {
  const current = draftTime.value
  if (!current) return
  const min = minParts.value
  const max = maxParts.value
  if (min && current.getTime() < min.time.getTime()) {
    draftDate.value = new Date(min.date)
    draftHour.value = min.hour
    draftMinute.value = min.minute
    return
  }
  if (max && current.getTime() > max.time.getTime()) {
    draftDate.value = new Date(max.date)
    draftHour.value = max.hour
    draftMinute.value = max.minute
  }
}

function loadDraft(): void {
  const current = parseDateTime(props.modelValue)
  const fallback = parseDateTime(props.fallback)
  const now = new Date()
  if (current) {
    draftDate.value = current.date
    draftHour.value = current.hour
    draftMinute.value = current.minute
  } else if (fallback) {
    draftDate.value = fallback.date
    draftHour.value = fallback.hour
    draftMinute.value = fallback.minute
  } else {
    draftDate.value = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    draftHour.value = '08'
    draftMinute.value = '00'
  }
  clampDraft()
}

watch(open, (value) => {
  if (value) loadDraft()
})

function onDatePicked(value: unknown): void {
  const normalized = normalizeDate(value)
  if (!normalized) return
  draftDate.value = normalized
  const min = minParts.value
  const max = maxParts.value
  const candidate = draftTime.value
  if (!candidate) return
  if (min && candidate.getTime() < min.time.getTime()) {
    draftHour.value = min.hour
    draftMinute.value = min.minute
  } else if (max && candidate.getTime() > max.time.getTime()) {
    draftHour.value = max.hour
    draftMinute.value = max.minute
  }
}

function ensureMinuteValid(): void {
  const options = minuteOptions.value
  const current = options.find((option) => option.value === draftMinute.value)
  if (current && !current.disabled) return
  const first = options.find((option) => !option.disabled)
  if (first) draftMinute.value = first.value
}

function onHourChange(value: string): void {
  draftHour.value = value
  ensureMinuteValid()
}

function onMinuteChange(value: string): void {
  const option = minuteOptions.value.find((item) => item.value === value)
  if (option && !option.disabled) draftMinute.value = value
}

function confirm(): void {
  if (!draftDate.value || rangeError.value) return
  const value = `${formatDate(draftDate.value)}T${draftHour.value}:${draftMinute.value}`
  emit('update:modelValue', value)
  open.value = false
}

function clearValue(): void {
  emit('update:modelValue', null)
  open.value = false
}
</script>
