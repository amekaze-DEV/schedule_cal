<template>
  <v-dialog :model-value="modelValue" max-width="520" persistent @update:model-value="onModel">
    <v-card class="form-dialog">
      <div class="form-dialog__head">
        <span class="form-dialog__icon">
          <v-icon icon="mdi-factory" size="22" />
        </span>
        <div class="form-dialog__headtext">
          <h3 class="form-dialog__title">{{ device ? '编辑装置' : '新增装置' }}</h3>
        </div>
        <v-btn icon="mdi-close" variant="text" size="small" aria-label="关闭" @click="close" />
      </div>

      <form class="form-dialog__body" @submit.prevent="submit">
        <v-text-field v-model="form.name" label="装置名称 *" placeholder="例如：示例装置C" autofocus />
        <v-text-field v-model="form.code" label="装置代码" placeholder="例如：C（可选）" />
        <v-text-field v-model="form.note" label="备注" placeholder="可选，例如：适用牌号范围" />

        <div v-if="error" class="form-dialog__error">
          <v-icon icon="mdi-alert-circle-outline" size="16" />
          <span>{{ error }}</span>
        </div>

        <div class="form-dialog__actions">
          <v-btn variant="text" type="button" @click="close">取消</v-btn>
          <v-btn color="primary" variant="flat" type="submit">{{ device ? '保存修改' : '新增装置' }}</v-btn>
        </div>
      </form>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import type { Device } from '@/core/types'
import { useAppStore } from '@/stores/app'

const props = defineProps<{ modelValue: boolean; device: Device | null }>()
const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'saved'): void
}>()

const store = useAppStore()
const form = reactive({ name: '', code: '', note: '' })
const error = ref('')

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    error.value = ''
    if (props.device) {
      form.name = props.device.name
      form.code = props.device.code
      form.note = props.device.note
    } else {
      form.name = ''
      form.code = ''
      form.note = ''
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
  try {
    const payload = { name: form.name, code: form.code, note: form.note }
    if (props.device) {
      store.updateDevice(props.device.id, payload)
      store.notify(`已更新装置「${form.name.trim()}」`, 'success')
    } else {
      store.addDevice(payload)
      store.notify(`已新增装置「${form.name.trim()}」`, 'success')
    }
    emit('saved')
    emit('update:modelValue', false)
  } catch (e) {
    error.value = (e as Error).message || '保存失败'
  }
}
</script>