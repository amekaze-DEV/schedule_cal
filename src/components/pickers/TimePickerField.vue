<template>
  <v-menu v-model="open" :close-on-content-click="false" location="bottom start" offset="6" :disabled="disabled">
    <template #activator="{ props: activatorProps }">
      <button
        type="button"
        v-bind="{ ...$attrs, ...activatorProps }"
        class="picker-trigger"
        :disabled="disabled"
        :title="title || '选择时间'"
      >
        <span class="picker-trigger__text mono">{{ modelValue || fallback }}</span>
        <v-icon icon="mdi-clock-outline" size="16" />
      </button>
    </template>

    <div class="picker-panel picker-panel--time">
      <div class="picker-panel__head">
        <span class="picker-panel__label">选择时间</span>
        <span class="picker-panel__value mono">{{ draftHour }}:{{ draftMinute }}</span>
      </div>

      <div class="picker-time-row picker-time-row--solo">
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

      <div class="picker-panel__actions">
        <span class="grow" />
        <v-btn variant="text" size="small" @click="open = false">取消</v-btn>
        <v-btn variant="flat" color="primary" size="small" @click="confirm">确定</v-btn>
      </div>
    </div>
  </v-menu>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import WheelSelect from '@/components/pickers/WheelSelect.vue'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    modelValue: string
    title?: string
    disabled?: boolean
    fallback?: string
  }>(),
  {
    title: '',
    disabled: false,
    fallback: '08:00',
  },
)

const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

const hourOptions = Array.from({ length: 24 }, (_, index) => {
  const value = String(index).padStart(2, '0')
  return { label: value, value }
})
const minuteOptions = Array.from({ length: 60 }, (_, index) => {
  const value = String(index).padStart(2, '0')
  return { label: value, value }
})

const open = ref(false)
const draftHour = ref('08')
const draftMinute = ref('00')

function parseTime(value: string | null | undefined): { hour: string; minute: string } | null {
  if (!value) return null
  const match = value.match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null
  return { hour: String(hour).padStart(2, '0'), minute: String(minute).padStart(2, '0') }
}

watch(open, (value) => {
  if (!value) return
  const parsed = parseTime(props.modelValue) ?? parseTime(props.fallback) ?? { hour: '08', minute: '00' }
  draftHour.value = parsed.hour
  draftMinute.value = parsed.minute
})

function onHourChange(value: string): void {
  draftHour.value = value
}

function onMinuteChange(value: string): void {
  draftMinute.value = value
}

function confirm(): void {
  emit('update:modelValue', `${draftHour.value}:${draftMinute.value}`)
  open.value = false
}
</script>
