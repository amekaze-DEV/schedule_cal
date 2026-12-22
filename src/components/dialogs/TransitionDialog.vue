<template>
  <v-dialog :model-value="modelValue" max-width="560" persistent @update:model-value="onModel">
    <v-card class="form-dialog">
      <div class="form-dialog__head">
        <span class="form-dialog__icon">
          <v-icon icon="mdi-swap-horizontal" size="22" />
        </span>
        <div class="form-dialog__headtext">
          <h3 class="form-dialog__title">{{ rule ? '编辑切换规则' : '新增切换规则' }}</h3>
        </div>
        <v-btn icon="mdi-close" variant="text" size="small" aria-label="关闭" @click="close" />
      </div>

      <form class="form-dialog__body" @submit.prevent="submit">
        <v-select
          v-model="form.deviceId"
          :items="deviceOptions"
          label="所属装置 *"
          placeholder="选择所属装置"
          @update:model-value="onDeviceChange"
        />
        <div class="form-row-2">
          <v-select
            v-model="form.fromGradeId"
            :items="fromOptions"
            label="切出牌号 *"
            :placeholder="form.deviceId ? '选择切出牌号' : '请先选择所属装置'"
            :disabled="!form.deviceId"
            @update:model-value="onFromChange"
          />
          <v-select
            v-model="form.toGradeId"
            :items="toOptions"
            label="切入牌号 *"
            :placeholder="form.fromGradeId ? '选择切入牌号' : '请先选择切出牌号'"
            :disabled="!form.fromGradeId"
          />
        </div>

        <div class="form-section-label">过渡料计算方式</div>
        <div class="mode-cards">
          <button type="button" class="mode-card" :class="{ 'is-active': form.mode === 'hours' }" @click="form.mode = 'hours'">
            <span class="mode-card__radio" />
            <span class="mode-card__title">按时间折算</span>
          </button>
          <button type="button" class="mode-card" :class="{ 'is-active': form.mode === 'qty' }" @click="form.mode = 'qty'">
            <span class="mode-card__radio" />
            <span class="mode-card__title">固定料量</span>
          </button>
        </div>

        <v-text-field
          v-model="valueText"
          :label="form.mode === 'hours' ? '过渡时间（小时）*' : '固定过渡料量（吨）*'"
          type="number"
          min="0"
          step="0.1"
          :suffix="form.mode === 'hours' ? 'h' : 't'"
          :placeholder="form.mode === 'hours' ? '例如：10' : '例如：70'"
        />
        <div class="transition-preview">
          <v-icon icon="mdi-calculator-variant-outline" size="15" />
          <span v-if="form.mode === 'hours'">排程中自动计算：切入过渡料 = {{ valuePreview }} h × 当前行负荷（t/h）</span>
          <span v-else>排程中自动填入：切入过渡料 = {{ valuePreview }} t（固定值）</span>
        </div>
        <v-text-field v-model="form.note" label="备注" placeholder="可选，例如：需清釜、过渡时间来源" class="mt-3" />

        <div v-if="error" class="form-dialog__error">
          <v-icon icon="mdi-alert-circle-outline" size="16" />
          <span>{{ error }}</span>
        </div>

        <div class="form-dialog__actions">
          <v-btn variant="text" type="button" @click="close">取消</v-btn>
          <v-btn color="primary" variant="flat" type="submit">{{ rule ? '保存修改' : '新增规则' }}</v-btn>
        </div>
      </form>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { TransitionMode, TransitionRule } from '@/core/types'
import { useAppStore } from '@/stores/app'

const props = defineProps<{ modelValue: boolean; rule: TransitionRule | null }>()
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'saved'): void
}>()

const store = useAppStore()
const form = reactive<{
  deviceId: string | null
  fromGradeId: string | null
  toGradeId: string | null
  mode: TransitionMode
  note: string
}>({
  deviceId: null,
  fromGradeId: null,
  toGradeId: null,
  mode: 'qty',
  note: '',
})
const valueText = ref('')
const error = ref('')

const deviceOptions = computed(() => store.devices.map((device) => ({ title: device.name, value: device.id })))
const gradeOptions = computed(() =>
  store.grades
    .filter((grade) => grade.deviceId === form.deviceId)
    .map((grade) => ({ title: grade.name, value: grade.id })),
)
const fromOptions = computed(() => gradeOptions.value)
const toOptions = computed(() =>
  gradeOptions.value.filter((option) => option.value !== form.fromGradeId),
)

function onDeviceChange(): void {
  form.fromGradeId = null
  form.toGradeId = null
}

function onFromChange(): void {
  if (form.toGradeId === form.fromGradeId) form.toGradeId = null
}

const valuePreview = computed(() => {
  if (valueText.value.trim() === '') return '—'
  const num = Number(valueText.value)
  return Number.isFinite(num) ? String(num) : '—'
})

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    error.value = ''
    if (props.rule) {
      const fromGrade = store.grades.find((grade) => grade.id === props.rule?.fromGradeId)
      const toGrade = store.grades.find((grade) => grade.id === props.rule?.toGradeId)
      form.deviceId = fromGrade?.deviceId ?? toGrade?.deviceId ?? null
      form.fromGradeId = props.rule.fromGradeId
      form.toGradeId = props.rule.toGradeId
      form.mode = props.rule.mode
      form.note = props.rule.note
      valueText.value = String(props.rule.value)
    } else {
      form.deviceId = null
      form.fromGradeId = null
      form.toGradeId = null
      form.mode = 'qty'
      form.note = ''
      valueText.value = ''
    }
  },
)

function onModel(value: boolean): void {
  emit('update:modelValue', value)
}

function close(): void {
  emit('update:modelValue', false)
}

function submit(): void {
  error.value = ''
  if (!form.deviceId) {
    error.value = '请选择所属装置'
    return
  }
  if (!form.fromGradeId || !form.toGradeId) {
    error.value = '请选择切出牌号与切入牌号'
    return
  }
  if (valueText.value.trim() === '') {
    error.value = form.mode === 'hours' ? '请填写过渡时间' : '请填写固定过渡料量'
    return
  }
  const value = Number(valueText.value)
  try {
    const payload = {
      fromGradeId: form.fromGradeId,
      toGradeId: form.toGradeId,
      mode: form.mode,
      value,
      note: form.note,
    }
    if (props.rule) {
      store.updateTransition(props.rule.id, payload)
      store.notify('已更新切换规则', 'success')
    } else {
      store.addTransition(payload)
      store.notify('已新增切换规则', 'success')
    }
    emit('saved')
    emit('update:modelValue', false)
  } catch (e) {
    error.value = (e as Error).message || '保存失败'
  }
}
</script>

<style scoped>
.form-section-label {
  margin: 4px 0 7px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: rgb(var(--v-theme-on-surface-variant));
}

.transition-preview {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 11px;
  background: rgb(var(--v-theme-primary-container) / 0.42);
  color: rgb(var(--v-theme-on-primary-container));
  font-size: 11.5px;
  line-height: 1.5;
}

.transition-preview .v-icon {
  margin-top: 1px;
  flex: 0 0 auto;
}
</style>
