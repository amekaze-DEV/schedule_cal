<template>
  <div
    ref="container"
    class="wheel-select"
    :class="{ 'is-disabled': disabled }"
    :style="{ height: `${itemHeight * visibleCount}px` }"
    role="listbox"
    :aria-label="label"
    :aria-disabled="disabled"
    :tabindex="disabled ? -1 : 0"
    @scroll="onScroll"
    @keydown="onKeydown"
  >
    <div class="wheel-select__spacer" :style="{ height: `${spacerHeight}px` }" />
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="wheel-select__item"
      :class="{ 'is-active': option.value === modelValue, 'is-disabled': option.disabled || disabled }"
      :style="{ height: `${itemHeight}px`, lineHeight: `${itemHeight}px` }"
      role="option"
      :aria-selected="option.value === modelValue"
      :aria-disabled="option.disabled || disabled"
      :disabled="option.disabled || disabled"
      :data-value="option.value"
      @click="onItemClick(option)"
    >
      {{ option.label }}
    </button>
    <div class="wheel-select__spacer" :style="{ height: `${spacerHeight}px` }" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

interface WheelOption {
  label: string
  value: string
  disabled?: boolean
}

const props = withDefaults(
  defineProps<{
    modelValue: string
    options: WheelOption[]
    label?: string
    itemHeight?: number
    visibleCount?: number
    disabled?: boolean
  }>(),
  {
    label: '',
    itemHeight: 32,
    visibleCount: 3,
    disabled: false,
  },
)

const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()

const container = ref<HTMLElement | null>(null)
const spacerHeight = computed(() => Math.floor(props.visibleCount / 2) * props.itemHeight)

let settleTimer: ReturnType<typeof setTimeout> | null = null

function indexOfValue(value: string): number {
  return props.options.findIndex((option) => option.value === value)
}

function findNearestEnabled(index: number): number {
  const current = props.options[index]
  if (current && !current.disabled) return index
  for (let offset = 1; offset < props.options.length; offset++) {
    const up = index - offset
    if (up >= 0 && props.options[up] && !props.options[up].disabled) return up
    const down = index + offset
    if (down < props.options.length && props.options[down] && !props.options[down].disabled) return down
  }
  return -1
}

function scrollToValue(value: string, behavior: ScrollBehavior = 'auto'): void {
  const el = container.value
  if (!el) return
  const index = indexOfValue(value)
  if (index < 0) return
  const top = index * props.itemHeight
  if (Math.abs(el.scrollTop - top) < 1) return
  el.scrollTo({ top, behavior })
}

function onItemClick(option: WheelOption): void {
  if (props.disabled || option.disabled) return
  if (option.value !== props.modelValue) emit('update:modelValue', option.value)
  scrollToValue(option.value, 'smooth')
}

function settleScroll(): void {
  const el = container.value
  if (!el || props.options.length === 0) return
  const rawIndex = Math.round(el.scrollTop / props.itemHeight)
  const clamped = Math.min(Math.max(rawIndex, 0), props.options.length - 1)
  const target = findNearestEnabled(clamped)
  if (target < 0) return
  if (target !== clamped) {
    el.scrollTo({ top: target * props.itemHeight, behavior: 'smooth' })
  }
  const option = props.options[target]
  if (option && option.value !== props.modelValue) emit('update:modelValue', option.value)
}

function onScroll(): void {
  if (settleTimer) clearTimeout(settleTimer)
  settleTimer = setTimeout(settleScroll, 90)
}

function onKeydown(event: KeyboardEvent): void {
  if (props.disabled) return
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  event.preventDefault()
  const currentIndex = Math.max(indexOfValue(props.modelValue), 0)
  const step = event.key === 'ArrowDown' ? 1 : -1
  let next = currentIndex + step
  while (next >= 0 && next < props.options.length && props.options[next].disabled) next += step
  if (next < 0 || next >= props.options.length) return
  const option = props.options[next]
  if (option.value !== props.modelValue) emit('update:modelValue', option.value)
  scrollToValue(option.value, 'smooth')
}

watch(
  () => props.modelValue,
  (value) => {
    void nextTick(() => scrollToValue(value))
  },
)

onMounted(() => {
  void nextTick(() => {
    scrollToValue(props.modelValue)
    requestAnimationFrame(() => scrollToValue(props.modelValue))
  })
})

onBeforeUnmount(() => {
  if (settleTimer) clearTimeout(settleTimer)
})
</script>
