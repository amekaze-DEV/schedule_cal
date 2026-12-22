<template>
  <div class="context-bar md-card md-card--flat">
    <div class="context-bar__group context-bar__group--device">
      <span class="context-bar__icon">
        <v-icon icon="mdi-factory" size="20" />
      </span>
      <div class="context-bar__field">
        <span class="context-bar__label">当前装置</span>
        <v-select
          :model-value="store.ui.deviceId"
          :items="store.devices"
          item-title="name"
          item-value="id"
          density="compact"
          variant="outlined"
          hide-details
          class="device-select"
          @update:model-value="onDeviceChange"
        />
      </div>
      <router-link to="/data?tab=devices" class="context-link">
        <v-icon icon="mdi-cog-outline" size="15" />
        管理装置
      </router-link>
    </div>

    <div class="context-bar__divider" />

    <div class="context-bar__group">
      <button class="month-arrow" title="上个月" aria-label="上个月" @click="store.shiftMonth(-1)">
        <v-icon icon="mdi-chevron-left" size="20" />
      </button>
      <v-menu v-model="monthMenuOpen" :close-on-content-click="false" offset="8">
        <template #activator="{ props }">
          <button class="month-trigger" v-bind="props" @click="popYear = store.ui.year">
            <v-icon icon="mdi-calendar-month-outline" size="17" />
            <span class="mono">{{ store.ui.year }}年{{ String(store.ui.month).padStart(2, '0') }}月</span>
            <v-icon icon="mdi-menu-down" size="16" />
          </button>
        </template>
        <div class="month-pop">
          <div class="month-pop__head">
            <button class="month-arrow" aria-label="上一年" @click="popYear--">
              <v-icon icon="mdi-chevron-left" size="18" />
            </button>
            <span class="month-pop__year mono">{{ popYear }} 年</span>
            <button class="month-arrow" aria-label="下一年" @click="popYear++">
              <v-icon icon="mdi-chevron-right" size="18" />
            </button>
          </div>
          <div class="month-pop__grid">
            <button
              v-for="m in 12"
              :key="m"
              class="month-cell"
              :class="{ 'is-active': popYear === store.ui.year && m === store.ui.month, 'is-now': popYear === today.getFullYear() && m === today.getMonth() + 1 }"
              @click="pickMonth(m)"
            >
              {{ m }}月
            </button>
          </div>
          <div class="month-pop__foot">
            <button class="cal-link" @click="pickToday">回到本月</button>
          </div>
        </div>
      </v-menu>
      <button class="month-arrow" title="下个月" aria-label="下个月" @click="store.shiftMonth(1)">
        <v-icon icon="mdi-chevron-right" size="20" />
      </button>
      <button class="today-btn" @click="store.goToday()">本月</button>
      <button class="today-btn" @click="store.goNextMonth()">下月</button>
    </div>

    <v-btn
      class="context-export"
      variant="flat"
      color="primary"
      prepend-icon="mdi-microsoft-excel"
      :loading="store.exporting"
      @click="emit('export')"
    >
      导出 XLSX
    </v-btn>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useAppStore } from '@/stores/app'

const store = useAppStore()
const emit = defineEmits<{ (e: 'export'): void }>()
const monthMenuOpen = ref(false)
const popYear = ref(store.ui.year)
const today = new Date()

function onDeviceChange(value: string | null): void {
  if (value) store.setDevice(value)
}

function pickMonth(month: number): void {
  store.setMonth(popYear.value, month)
  monthMenuOpen.value = false
}

function pickToday(): void {
  const now = new Date()
  popYear.value = now.getFullYear()
  store.setMonth(now.getFullYear(), now.getMonth() + 1)
  monthMenuOpen.value = false
}
</script>

<style scoped>
.context-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  padding: 12px 16px;
  border-radius: 22px;
  margin-bottom: 16px;
}

.context-bar__group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.context-bar__group--device {
  flex: 1 1 380px;
  gap: 10px;
}

.context-bar__icon {
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
}

.context-bar__field {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.context-bar__label {
  font-size: 14px;
  font-weight: 650;
  color: rgb(var(--v-theme-on-surface));
  line-height: 1;
  white-space: nowrap;
}

.device-select {
  flex: 0 0 auto;
  max-width: 200px;
}

.device-select :deep(.v-field) {
  min-height: 36px;
  border-radius: 12px !important;
  font-weight: 650;
}

.device-select :deep(.v-field__input) {
  min-height: 36px;
  padding-top: 0;
  padding-bottom: 0;
  font-size: 14px !important;
  font-weight: 650;
}

.device-select :deep(.v-field__append-inner) {
  padding-top: 5px;
}

.context-pill,
.stat-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgb(var(--v-theme-surface-container-high));
  color: rgb(var(--v-theme-on-surface-variant));
  font-size: 11.5px;
  font-weight: 550;
  white-space: nowrap;
}

.context-pill b,
.stat-pill b {
  color: rgb(var(--v-theme-on-surface));
  font-weight: 700;
}

.stat-pill--makeup {
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
}

.stat-pill--makeup b {
  color: inherit;
}

.stat-pill--warn {
  background: rgb(var(--v-theme-warning-container));
  color: rgb(var(--v-theme-on-warning-container));
}

.context-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 650;
  color: rgb(var(--v-theme-primary));
  white-space: nowrap;
  transition: background 0.15s var(--sc-ease);
}

.context-link:hover {
  background: rgba(var(--v-theme-primary), 0.08);
}

.context-bar__divider {
  width: 1px;
  height: 24px;
  background: var(--sc-card-border);
}

.month-arrow {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 0;
  background: transparent;
  color: rgb(var(--v-theme-on-surface-variant));
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  transition: background 0.15s var(--sc-ease);
}

.month-arrow:hover {
  background: rgba(var(--v-theme-on-surface), 0.08);
  color: rgb(var(--v-theme-on-surface));
}

.month-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid transparent;
  background: var(--sc-input-bg);
  color: rgb(var(--v-theme-on-surface));
  font-size: 14px;
  font-weight: 650;
  cursor: pointer;
  transition:
    background 0.15s var(--sc-ease),
    border-color 0.15s var(--sc-ease);
}

.month-trigger:hover {
  background: var(--sc-input-bg-hover);
}

.month-trigger:focus-visible {
  outline: none;
  border-color: rgb(var(--v-theme-primary));
}

.today-btn {
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  border: 0;
  background: transparent;
  color: rgb(var(--v-theme-primary));
  font-size: 12.5px;
  font-weight: 650;
  cursor: pointer;
}

.today-btn:hover {
  background: rgba(var(--v-theme-primary), 0.08);
}

.month-pop {
  width: 286px;
  padding: 12px;
  border-radius: 16px;
  background: rgb(var(--v-theme-surface-container-lowest));
  color: rgb(var(--v-theme-on-surface));
  border: 1px solid var(--sc-card-border);
  box-shadow: 0 18px 48px rgb(0 0 0 / 0.18);
}

.month-pop__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px 8px;
}

.month-pop__year {
  font-size: 14px;
  font-weight: 700;
}

.month-pop__grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.month-cell {
  height: 36px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: rgb(var(--v-theme-on-surface));
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s var(--sc-ease);
}

.month-cell:hover {
  background: rgba(var(--v-theme-on-surface), 0.06);
}

.month-cell.is-now {
  color: rgb(var(--v-theme-primary));
  font-weight: 750;
}

.month-cell.is-active {
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}

.month-pop__foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid var(--sc-card-border);
  font-size: 10.5px;
  color: rgb(var(--v-theme-on-surface-variant));
}

.cal-link {
  border: 0;
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
  font-size: 11px;
  font-weight: 650;
  padding: 5px 10px;
  border-radius: 999px;
  cursor: pointer;
}

.context-export {
  margin-left: auto;
  flex: 0 0 auto;
  height: 36px;
}

@media (max-width: 1180px) {
  .context-bar__divider {
    display: none;
  }

  .context-bar__stats {
    margin-left: 0;
  }
}
</style>
