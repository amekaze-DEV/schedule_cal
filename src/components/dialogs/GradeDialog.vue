<template>
  <v-dialog :model-value="modelValue" max-width="520" persistent @update:model-value="onModel">
    <v-card class="form-dialog">
      <div class="form-dialog__head">
        <span class="form-dialog__icon form-dialog__icon--tertiary">
          <v-icon icon="mdi-tag-outline" size="22" />
        </span>
        <div class="form-dialog__headtext">
          <h3 class="form-dialog__title">{{ grade ? '编辑牌号' : '新增牌号' }}</h3>
        </div>
        <v-btn icon="mdi-close" variant="text" size="small" aria-label="关闭" @click="close" />
      </div>

      <form class="form-dialog__body" @submit.prevent="submit">
        <v-text-field v-model="form.name" label="牌号名称 *" placeholder="例如：示例牌号F" autofocus />
        <v-select
          v-model="form.deviceId"
          :items="store.devices"
          item-title="name"
          item-value="id"
          label="所属装置 *"
          placeholder="选择所属装置"
          :disabled="used"
        />
        <v-text-field
          v-model="loadText"
          label="默认负荷"
          type="number"
          min="0"
          step="0.1"
          suffix="t/h"
          placeholder="留空则由用户在排程行手动填写"
        />
        <v-text-field v-model="form.note" label="备注" placeholder="可选，例如：熔指、用途" />

        <div v-if="error" class="form-dialog__error">
          <v-icon icon="mdi-alert-circle-outline" size="16" />
          <span>{{ error }}</span>
        </div>

        <div class="form-dialog__actions">
          <v-btn variant="text" type="button" @click="close">取消</v-btn>
          <v-btn color="primary" variant="flat" type="submit">{{ grade ? '保存修改' : '新增牌号' }}</v-btn>
        </div>
      </form>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { Grade } from '@/core/types'
import { useAppStore } from '@/stores/app'

const props = defineProps<{ modelValue: boolean; grade: Grade | null }>()
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'saved'): void
}>()

const store = useAppStore()
const form = reactive({ name: '', deviceId: '', note: '' })
const loadText = ref('')
const error = ref('')

const used = computed(() => (props.grade ? (store.gradeUsageCount[props.grade.id] ?? 0) > 0 : false))

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    error.value = ''
    if (props.grade) {
      form.name = props.grade.name
      form.deviceId = props.grade.deviceId
      form.note = props.grade.note
      loadText.value = props.grade.defaultLoad != null ? String(props.grade.defaultLoad) : ''
    } else {
      const preferred = store.ui.deviceId && store.devices.some((d) => d.id === store.ui.deviceId) ? store.ui.deviceId : store.devices[0]?.id ?? ''
      form.name = ''
      form.deviceId = preferred
      form.note = ''
      loadText.value = ''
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
    error.value = '请选择牌号所属装置'
    return
  }
  const defaultLoad = loadText.value.trim() === '' ? null : Number(loadText.value)
  try {
    const payload = { name: form.name, deviceId: form.deviceId, defaultLoad, note: form.note }
    if (props.grade) {
      store.updateGrade(props.grade.id, payload)
      store.notify(`已更新牌号「${form.name.trim()}」`, 'success')
    } else {
      store.addGrade(payload)
      store.notify(`已新增牌号「${form.name.trim()}」`, 'success')
    }
    emit('saved')
    emit('update:modelValue', false)
  } catch (e) {
    error.value = (e as Error).message || '保存失败'
  }
}
</script>