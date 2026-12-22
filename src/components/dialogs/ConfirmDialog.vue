<template>
  <v-dialog :model-value="modelValue" max-width="430" persistent @update:model-value="onModel">
    <v-card class="form-dialog">
      <div class="form-dialog__head">
        <span class="form-dialog__icon" :class="{ 'form-dialog__icon--warn': warn }">
          <v-icon :icon="icon" size="22" />
        </span>
        <div class="form-dialog__headtext">
          <h3 class="form-dialog__title">{{ title }}</h3>
          <p v-if="subtitle" class="form-dialog__subtitle">{{ subtitle }}</p>
        </div>
      </div>
      <p class="confirm-dialog__message">{{ message }}</p>
      <div class="form-dialog__actions">
        <v-btn variant="text" :disabled="loading" @click="close">取消</v-btn>
        <v-btn :color="confirmColor" variant="flat" :loading="loading" @click="$emit('confirm')">{{ confirmText }}</v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    modelValue: boolean
    title: string
    subtitle?: string
    message: string
    confirmText?: string
    confirmColor?: string
    icon?: string
    warn?: boolean
    loading?: boolean
  }>(),
  {
    subtitle: '',
    confirmText: '确认',
    confirmColor: 'primary',
    icon: 'mdi-help-circle-outline',
    warn: false,
    loading: false,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'confirm'): void
}>()

function onModel(value: boolean): void {
  emit('update:modelValue', value)
}

function close(): void {
  emit('update:modelValue', false)
}
</script>

<style scoped>
.confirm-dialog__message {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: rgb(var(--v-theme-on-surface-variant));
  white-space: pre-line;
}
</style>
