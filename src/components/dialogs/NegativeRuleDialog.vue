<template>
  <v-dialog :model-value="modelValue" max-width="540" persistent @update:model-value="onModel">
    <v-card class="form-dialog">
      <div class="form-dialog__head">
        <span class="form-dialog__icon form-dialog__icon--warn">
          <v-icon icon="mdi-block-helper" size="22" />
        </span>
        <div class="form-dialog__headtext">
          <h3 class="form-dialog__title">{{ rule ? '编辑负面清单规则' : '新增负面清单规则' }}</h3>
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
        <v-textarea v-model="form.reason" label="禁止原因" placeholder="例如：需先经过过渡牌号 / 牌号跨度大，需增加清釜时间" rows="3" auto-grow />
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
import type { NegativeRule } from '@/core/types'
import { useAppStore } from '@/stores/app'

const props = defineProps<{ modelValue: boolean; rule: NegativeRule | null }>()
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'saved'): void
}>()

const store = useAppStore()
const form = reactive<{ deviceId: string | null; fromGradeId: string | null; toGradeId: string | null; reason: string }>({
  deviceId: null,
  fromGradeId: null,
  toGradeId: null,
  reason: '',
})
const error = ref('')

const deviceOptions = computed(() => store.devices.map((device) => ({ title: device.name, value: device.id })))
const gradeOptions = computed(() =>
  store.grades
    .filter((grade) => grade.deviceId === form.deviceId)
    .map((grade) => ({ title: grade.name, value: grade.id })),
)
const fromOptions = computed(() => gradeOptions.value)
const toOptions = computed(() => gradeOptions.value.filter((option) => option.value !== form.fromGradeId))

function onDeviceChange(): void {
  form.fromGradeId = null
  form.toGradeId = null
}

function onFromChange(): void {
  if (form.toGradeId === form.fromGradeId) form.toGradeId = null
}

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
      form.reason = props.rule.reason
    } else {
      form.deviceId = null
      form.fromGradeId = null
      form.toGradeId = null
      form.reason = ''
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
  try {
    const payload = { fromGradeId: form.fromGradeId, toGradeId: form.toGradeId, reason: form.reason }
    if (props.rule) {
      store.updateNegative(props.rule.id, payload)
      store.notify('已更新负面清单规则', 'success')
    } else {
      store.addNegative(payload)
      store.notify('已新增负面清单规则', 'success')
    }
    emit('saved')
    emit('update:modelValue', false)
  } catch (e) {
    error.value = (e as Error).message || '保存失败'
  }
}
</script>
