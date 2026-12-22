<template>
  <div class="page data-page">
    <header class="page-head">
      <div>
        <div class="eyebrow">Master Data</div>
        <h1 class="page-title">数据管理</h1>
      </div>
      <div class="page-head__actions">
        <v-btn variant="tonal" color="primary" :prepend-icon="addAction.icon" @click="addAction.handler">
          {{ addAction.label }}
        </v-btn>
      </div>
    </header>

    <div class="tabs-bar" role="tablist" aria-label="数据管理分类">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        role="tab"
        class="tab-btn"
        :class="{ 'is-active': activeTab === tab.key }"
        :aria-selected="activeTab === tab.key"
        @click="setTab(tab.key)"
      >
        <v-icon :icon="tab.icon" size="18" />
        <span>{{ tab.label }}</span>
        <span class="tab-count mono">{{ tabCounts[tab.key] }}</span>
      </button>
    </div>

    <!-- 装置管理 -->
    <section v-if="activeTab === 'devices'" class="tab-panel">
      <div class="panel-head">
        <h2 class="panel-title">装置管理</h2>
      </div>
      <div class="device-grid">
        <article v-for="device in store.devices" :key="device.id" class="device-card" :class="{ 'is-current': device.id === store.ui.deviceId }">
          <div class="device-card__head">
            <span class="device-card__icon"><v-icon icon="mdi-factory" size="22" /></span>
            <div class="grow">
              <div class="device-card__name">{{ device.name }}</div>
              <div class="device-card__code">
                <span v-if="device.code" class="sc-chip sc-chip--info">{{ device.code }}</span>
                <span v-if="device.id === store.ui.deviceId" class="sc-chip sc-chip--primary">当前计算装置</span>
              </div>
            </div>
            <v-menu location="bottom end">
              <template #activator="{ props }">
                <v-btn v-bind="props" icon="mdi-dots-vertical" variant="text" size="small" aria-label="装置操作" />
              </template>
              <v-list density="compact">
                <v-list-item prepend-icon="mdi-pencil-outline" title="编辑装置" @click="openDeviceDialog(device)" />
                <v-list-item
                  prepend-icon="mdi-delete-outline"
                  title="删除装置"
                  :disabled="store.devices.length <= 1"
                  @click="askDeleteDevice(device)"
                />
              </v-list>
            </v-menu>
          </div>

          <p class="device-card__note">{{ device.note || '暂无备注' }}</p>

          <div class="device-card__metrics">

            <div class="device-metric">
              <span class="device-metric__label">已排程月份</span>
              <span class="device-metric__value mono">{{ deviceStats(device.id).months }} <small>个月</small></span>
            </div>
            <div class="device-metric">
              <span class="device-metric__label">排程行数</span>
              <span class="device-metric__value mono">{{ deviceStats(device.id).rows }} <small>行</small></span>
            </div>
          </div>

          <div class="device-card__foot">
            <v-btn
              v-if="device.id !== store.ui.deviceId"
              variant="tonal"
              color="primary"
              size="small"
              prepend-icon="mdi-calculator-variant-outline"
              @click="useDevice(device)"
            >
              切换到此装置计算
            </v-btn>
            <span v-else class="device-card__current-note">
              <v-icon icon="mdi-check-circle-outline" size="15" /> 当前正在使用此装置排产
            </span>
            <div class="grow" />
            <v-btn variant="text" size="small" prepend-icon="mdi-pencil-outline" @click="openDeviceDialog(device)">编辑</v-btn>
          </div>
        </article>
      </div>
    </section>

    <!-- 牌号管理 -->
    <section v-else-if="activeTab === 'grades'" class="tab-panel">
      <div class="panel-head">
        <h2 class="panel-title">牌号管理</h2>
        <span class="panel-meta">共 {{ filteredGrades.length }} 个牌号</span>
      </div>
      <div class="filter-bar filter-bar--single">
        <v-select
          v-model="gradeFilter.deviceId"
          :items="deviceFilterOptions"
          label="所属装置"
          placeholder="全部装置"
          clearable
          density="compact"
          hide-details
        />
      </div>
      <div class="md-card table-card">
        <div v-if="filteredGrades.length === 0" class="table-empty">
          <v-icon icon="mdi-filter-off-outline" size="30" />
          <div>没有符合筛选条件的牌号</div>
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>牌号名称</th>
                <th>所属装置</th>
                <th class="th-right">默认负荷 (t/h)</th>
                <th>备注</th>
                <th class="th-center">被引用</th>
                <th class="th-right">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(grade, idx) in filteredGrades" :key="grade.id">
                <td>
                  <div class="name-cell">
                    <span class="name-avatar" :class="`tone-${idx % 5}`">{{ grade.name.slice(0, 1) }}</span>
                    <span class="name-cell__main">{{ grade.name }}</span>
                  </div>
                </td>
                <td>
                  <span class="sc-chip sc-chip--primary">{{ deviceNameOfGrade(grade.deviceId) }}</span>
                </td>
                <td class="text-right mono">
                  <template v-if="grade.defaultLoad != null">{{ grade.defaultLoad.toFixed(2) }}</template>
                  <span v-else class="muted">未设置</span>
                </td>
                <td class="muted cell-note">{{ grade.note || '—' }}</td>
                <td class="text-center">
                  <span class="sc-chip" :class="(store.gradeUsageCount[grade.id] ?? 0) > 0 ? 'sc-chip--info' : 'sc-chip--ok'">
                    {{ store.gradeUsageCount[grade.id] ?? 0 }} 处
                  </span>
                </td>
                <td>
                  <div class="row-actions">
                    <v-btn icon="mdi-pencil-outline" variant="text" size="small" title="编辑牌号" @click="openGradeDialog(grade)" />
                    <v-btn
                      icon="mdi-delete-outline"
                      variant="text"
                      size="small"
                      color="error"
                      :title="(store.gradeUsageCount[grade.id] ?? 0) > 0 ? '已被规则或排程引用，无法删除' : '删除牌号'"
                      @click="deleteGrade(grade)"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- 切换数据 -->
    <section v-else-if="activeTab === 'transitions'" class="tab-panel">
      <div class="panel-head">
        <h2 class="panel-title">切换数据</h2>
        <span class="panel-meta">共 {{ filteredTransitions.length }} 条规则</span>
      </div>
      <div class="filter-bar">
        <v-select
          v-model="transitionFilter.deviceId"
          :items="deviceFilterOptions"
          label="所属装置"
          placeholder="全部装置"
          clearable
          density="compact"
          hide-details
        />
        <v-select
          v-model="transitionFilter.fromGradeId"
          :items="fromFilterOptions"
          label="切出牌号"
          placeholder="全部牌号"
          clearable
          density="compact"
          hide-details
        />
        <v-select
          v-model="transitionFilter.toGradeId"
          :items="toFilterOptions"
          label="切入牌号"
          placeholder="全部牌号"
          clearable
          density="compact"
          hide-details
        />
      </div>
      <div class="md-card table-card">
        <div v-if="store.transitions.length === 0" class="table-empty">
          <v-icon icon="mdi-swap-horizontal" size="30" />
          <div>还没有切换规则</div>
        </div>
        <div v-else-if="filteredTransitions.length === 0" class="table-empty">
          <v-icon icon="mdi-filter-off-outline" size="30" />
          <div>没有符合筛选条件的切换规则</div>
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>切换顺序</th>
                <th>所属装置</th>
                <th>计算方式</th>
                <th class="th-right">数值</th>
                <th class="th-right">标准过渡料量</th>
                <th>备注</th>
                <th class="th-right">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="rule in filteredTransitions" :key="rule.id">
                <td>
                  <div class="order-cell">
                    <span class="grade-pill">{{ gradeName(rule.fromGradeId) }}</span>
                    <v-icon icon="mdi-arrow-right" size="14" />
                    <span class="grade-pill grade-pill--in">{{ gradeName(rule.toGradeId) }}</span>
                  </div>
                </td>
                <td>
                  <span class="sc-chip sc-chip--primary">{{ deviceNameOfGrade(gradeDeviceId(rule.fromGradeId)) }}</span>
                </td>
                <td>
                  <span class="sc-chip" :class="rule.mode === 'hours' ? 'sc-chip--primary' : 'sc-chip--tertiary'">
                    <v-icon :icon="rule.mode === 'hours' ? 'mdi-clock-outline' : 'mdi-scale-balance'" size="13" />
                    {{ rule.mode === 'hours' ? '按时间折算' : '固定料量' }}
                  </span>
                </td>
                <td class="text-right mono strong">
                  {{ rule.value }} <small>{{ rule.mode === 'hours' ? 'h' : 't' }}</small>
                </td>
                <td class="text-right mono strong">
                  <template v-if="standardTransitionQty(rule) != null">
                    {{ formatNumber(standardTransitionQty(rule)) }} <small>t</small>
                  </template>
                  <span v-else class="muted">—</span>
                </td>
                <td class="muted cell-note">{{ rule.note || '—' }}</td>
                <td>
                  <div class="row-actions">
                    <v-btn icon="mdi-pencil-outline" variant="text" size="small" title="编辑规则" @click="openTransitionDialog(rule)" />
                    <v-btn icon="mdi-delete-outline" variant="text" size="small" color="error" title="删除规则" @click="deleteTransition(rule)" />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- 负面清单 -->
    <section v-else class="tab-panel">
      <div class="panel-head">
        <h2 class="panel-title">负面清单</h2>
        <span class="panel-meta">共 {{ filteredNegative.length }} 条规则</span>
      </div>
      <div class="filter-bar">
        <v-select
          v-model="negativeFilter.deviceId"
          :items="deviceFilterOptions"
          label="所属装置"
          placeholder="全部装置"
          clearable
          density="compact"
          hide-details
        />
        <v-select
          v-model="negativeFilter.fromGradeId"
          :items="negativeFromFilterOptions"
          label="切出牌号"
          placeholder="全部牌号"
          clearable
          density="compact"
          hide-details
        />
        <v-select
          v-model="negativeFilter.toGradeId"
          :items="negativeToFilterOptions"
          label="切入牌号"
          placeholder="全部牌号"
          clearable
          density="compact"
          hide-details
        />
      </div>
      <div class="md-card table-card">
        <div v-if="store.negativeList.length === 0" class="table-empty">
          <v-icon icon="mdi-shield-check-outline" size="30" />
          <div>负面清单为空</div>
        </div>
        <div v-else-if="filteredNegative.length === 0" class="table-empty">
          <v-icon icon="mdi-filter-off-outline" size="30" />
          <div>没有符合筛选条件的负面清单规则</div>
        </div>
        <div v-else class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>禁止顺序（切出 → 切入）</th>
                <th>所属装置</th>
                <th>禁止原因</th>
                <th class="th-right">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="rule in filteredNegative" :key="rule.id">
                <td>
                  <div class="order-cell">
                    <span class="grade-pill grade-pill--forbidden">{{ gradeName(rule.fromGradeId) }}</span>
                    <v-icon icon="mdi-close" size="13" color="error" />
                    <span class="grade-pill">{{ gradeName(rule.toGradeId) }}</span>
                  </div>
                </td>
                <td>
                  <span class="sc-chip sc-chip--primary">{{ deviceNameOfGrade(gradeDeviceId(rule.fromGradeId)) }}</span>
                </td>
                <td class="cell-note">{{ rule.reason || '未填写原因' }}</td>
                <td>
                  <div class="row-actions">
                    <v-btn icon="mdi-pencil-outline" variant="text" size="small" title="编辑规则" @click="openNegativeDialog(rule)" />
                    <v-btn icon="mdi-delete-outline" variant="text" size="small" color="error" title="删除规则" @click="deleteNegative(rule)" />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <DeviceDialog v-model="deviceDialogOpen" :device="editingDevice" />
    <GradeDialog v-model="gradeDialogOpen" :grade="editingGrade" />
    <TransitionDialog v-model="transitionDialogOpen" :rule="editingTransition" />
    <NegativeDialog v-model="negativeDialogOpen" :rule="editingNegative" />

    <ConfirmDialog
      :model-value="deviceToDelete != null"
      title="删除装置？"
      :message="deleteDeviceMessage"
      confirm-text="删除装置"
      confirm-color="error"
      icon="mdi-delete-outline"
      warn
      @update:model-value="(value) => { if (!value) deviceToDelete = null }"
      @confirm="confirmDeleteDevice"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ConfirmDialog from '@/components/dialogs/ConfirmDialog.vue'
import DeviceDialog from '@/components/dialogs/DeviceDialog.vue'
import GradeDialog from '@/components/dialogs/GradeDialog.vue'
import NegativeDialog from '@/components/dialogs/NegativeRuleDialog.vue'
import TransitionDialog from '@/components/dialogs/TransitionDialog.vue'
import { formatNumber } from '@/core/datetime'
import type { Device, Grade, NegativeRule, TransitionRule } from '@/core/types'
import { useAppStore } from '@/stores/app'

type TabKey = 'devices' | 'grades' | 'transitions' | 'negative'

const store = useAppStore()
const route = useRoute()
const router = useRouter()

const tabs: { key: TabKey; label: string; icon: string }[] = [
  { key: 'devices', label: '装置', icon: 'mdi-factory' },
  { key: 'grades', label: '牌号', icon: 'mdi-tag-multiple-outline' },
  { key: 'transitions', label: '切换数据', icon: 'mdi-swap-horizontal' },
  { key: 'negative', label: '负面清单', icon: 'mdi-shield-alert-outline' },
]
const tabCounts = computed<Record<TabKey, number>>(() => ({
  devices: store.devices.length,
  grades: store.grades.length,
  transitions: store.transitions.length,
  negative: store.negativeList.length,
}))

const activeTab = ref<TabKey>(normalizeTab(route.query.tab))

watch(
  () => route.query.tab,
  (value) => {
    activeTab.value = normalizeTab(value)
  },
)

function normalizeTab(value: unknown): TabKey {
  const text = Array.isArray(value) ? value[0] : value
  if (text === 'grades' || text === 'transitions' || text === 'negative' || text === 'devices') return text
  return 'devices'
}

function setTab(tab: TabKey): void {
  activeTab.value = tab
  void router.replace({ path: '/data', query: { ...route.query, tab } })
}

const addAction = computed(() => {
  if (activeTab.value === 'devices') return { label: '新增装置', icon: 'mdi-plus', handler: () => openDeviceDialog(null) }
  if (activeTab.value === 'grades') return { label: '新增牌号', icon: 'mdi-plus', handler: () => openGradeDialog(null) }
  if (activeTab.value === 'transitions') return { label: '新增切换规则', icon: 'mdi-plus', handler: () => openTransitionDialog(null) }
  return { label: '新增负面规则', icon: 'mdi-plus', handler: () => openNegativeDialog(null) }
})

// ---------- 装置 ----------
const deviceDialogOpen = ref(false)
const editingDevice = ref<Device | null>(null)
const deviceToDelete = ref<Device | null>(null)

const deleteDeviceMessage = computed(() => {
  const device = deviceToDelete.value
  if (!device) return ''
  const stats = deviceStats(device.id)
  return stats.months > 0
    ? `删除「${device.name}」将同时移除该装置已保存的 ${stats.months} 个月份排程（共 ${stats.rows} 行数据），此操作不可撤销。`
    : `删除「${device.name}」后不可恢复，此操作不可撤销。`
})

function openDeviceDialog(device: Device | null): void {
  editingDevice.value = device
  deviceDialogOpen.value = true
}

function deviceStats(deviceId: string): { months: number; rows: number } {
  let months = 0
  let rows = 0
  for (const [key, schedule] of Object.entries(store.data.schedules)) {
    if (!key.startsWith(`${deviceId}::`)) continue
    const filled = schedule.rows.filter(
      (row) =>
        row.endTime != null ||
        row.gradeId != null ||
        row.plannedQty != null ||
        row.transitionQty != null ||
        row.transitionManual ||
        row.load != null,
    ).length
    if (filled > 0) {
      months++
      rows += filled
    }
  }
  return { months, rows }
}

function useDevice(device: Device): void {
  store.setDevice(device.id)
  void router.push('/calculator')
}

function askDeleteDevice(device: Device): void {
  deviceToDelete.value = device
}

function confirmDeleteDevice(): void {
  const device = deviceToDelete.value
  if (!device) return
  try {
    store.removeDevice(device.id)
    store.notify(`已删除装置「${device.name}」`, 'success')
  } catch (e) {
    store.notify((e as Error).message || '删除失败', 'error')
  } finally {
    deviceToDelete.value = null
  }
}

// ---------- 牌号 ----------
const gradeDialogOpen = ref(false)
const editingGrade = ref<Grade | null>(null)
const gradeFilter = reactive<{ deviceId: string | null }>({ deviceId: null })
const filteredGrades = computed(() =>
  gradeFilter.deviceId
    ? store.grades.filter((grade) => grade.deviceId === gradeFilter.deviceId)
    : store.grades,
)

function openGradeDialog(grade: Grade | null): void {
  editingGrade.value = grade
  gradeDialogOpen.value = true
}

function deleteGrade(grade: Grade): void {
  try {
    store.removeGrade(grade.id)
    store.notify(`已删除牌号「${grade.name}」`, 'success')
  } catch (e) {
    store.notify((e as Error).message || '删除失败', 'error')
  }
}

// ---------- 切换数据 ----------
const transitionDialogOpen = ref(false)
const editingTransition = ref<TransitionRule | null>(null)

const transitionFilter = reactive<{ deviceId: string | null; fromGradeId: string | null; toGradeId: string | null }>({
  deviceId: null,
  fromGradeId: null,
  toGradeId: null,
})

const deviceFilterOptions = computed(() => store.devices.map((device) => ({ title: device.name, value: device.id })))

const filteredGradePool = computed(() =>
  transitionFilter.deviceId
    ? store.grades.filter((grade) => grade.deviceId === transitionFilter.deviceId)
    : store.grades,
)

const fromFilterOptions = computed(() =>
  filteredGradePool.value.map((grade) => ({ title: grade.name, value: grade.id })),
)

const toFilterOptions = computed(() =>
  filteredGradePool.value.map((grade) => ({ title: grade.name, value: grade.id })),
)

watch(
  () => transitionFilter.deviceId,
  () => {
    const pool = filteredGradePool.value
    if (transitionFilter.fromGradeId && !pool.some((grade) => grade.id === transitionFilter.fromGradeId)) {
      transitionFilter.fromGradeId = null
    }
    if (transitionFilter.toGradeId && !pool.some((grade) => grade.id === transitionFilter.toGradeId)) {
      transitionFilter.toGradeId = null
    }
  },
)

const filteredTransitions = computed(() =>
  store.transitions.filter((rule) => {
    if (transitionFilter.deviceId && gradeDeviceId(rule.fromGradeId) !== transitionFilter.deviceId) return false
    if (transitionFilter.fromGradeId && rule.fromGradeId !== transitionFilter.fromGradeId) return false
    if (transitionFilter.toGradeId && rule.toGradeId !== transitionFilter.toGradeId) return false
    return true
  }),
)

function standardTransitionQty(rule: TransitionRule): number | null {
  if (rule.mode === 'qty') return rule.value
  const load = gradeById(rule.fromGradeId)?.defaultLoad
  return load != null && load > 0 ? rule.value * load : null
}

// ---------- 负面清单筛选 ----------
const negativeFilter = reactive<{ deviceId: string | null; fromGradeId: string | null; toGradeId: string | null }>({
  deviceId: null,
  fromGradeId: null,
  toGradeId: null,
})

const negativeGradePool = computed(() =>
  negativeFilter.deviceId
    ? store.grades.filter((grade) => grade.deviceId === negativeFilter.deviceId)
    : store.grades,
)

const negativeFromFilterOptions = computed(() =>
  negativeGradePool.value.map((grade) => ({ title: grade.name, value: grade.id })),
)

const negativeToFilterOptions = computed(() =>
  negativeGradePool.value.map((grade) => ({ title: grade.name, value: grade.id })),
)

watch(
  () => negativeFilter.deviceId,
  () => {
    const pool = negativeGradePool.value
    if (negativeFilter.fromGradeId && !pool.some((grade) => grade.id === negativeFilter.fromGradeId)) {
      negativeFilter.fromGradeId = null
    }
    if (negativeFilter.toGradeId && !pool.some((grade) => grade.id === negativeFilter.toGradeId)) {
      negativeFilter.toGradeId = null
    }
  },
)

const filteredNegative = computed(() =>
  store.negativeList.filter((rule) => {
    if (negativeFilter.deviceId && gradeDeviceId(rule.fromGradeId) !== negativeFilter.deviceId) return false
    if (negativeFilter.fromGradeId && rule.fromGradeId !== negativeFilter.fromGradeId) return false
    if (negativeFilter.toGradeId && rule.toGradeId !== negativeFilter.toGradeId) return false
    return true
  }),
)

function openTransitionDialog(rule: TransitionRule | null): void {
  editingTransition.value = rule
  transitionDialogOpen.value = true
}

function deleteTransition(rule: TransitionRule): void {
  store.removeTransition(rule.id)
  store.notify('已删除切换规则', 'info')
}

// ---------- 负面清单 ----------
const negativeDialogOpen = ref(false)
const editingNegative = ref<NegativeRule | null>(null)

function openNegativeDialog(rule: NegativeRule | null): void {
  editingNegative.value = rule
  negativeDialogOpen.value = true
}

function deleteNegative(rule: NegativeRule): void {
  store.removeNegative(rule.id)
  store.notify('已删除负面清单规则', 'info')
}

function gradeById(id: string): Grade | undefined {
  return store.grades.find((grade) => grade.id === id)
}

function gradeName(id: string): string {
  return gradeById(id)?.name ?? '未知牌号'
}

function gradeDeviceId(gradeId: string): string {
  return gradeById(gradeId)?.deviceId ?? ''
}

function deviceNameOfGrade(deviceId: string): string {
  return store.devices.find((device) => device.id === deviceId)?.name ?? '未知装置'
}
</script>

<style scoped>
.tabs-bar {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px;
  border-radius: 18px;
  background: rgb(var(--v-theme-surface-container-low));
  border: 1px solid var(--sc-card-border);
  margin-bottom: 18px;
  flex-wrap: wrap;
}

.tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 38px;
  padding: 0 13px;
  border: 0;
  border-radius: 13px;
  background: transparent;
  color: rgb(var(--v-theme-on-surface-variant));
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background 0.16s var(--sc-ease),
    color 0.16s var(--sc-ease),
    box-shadow 0.16s var(--sc-ease);
}

.tab-btn:hover {
  background: rgb(var(--v-theme-on-surface) / 0.05);
  color: rgb(var(--v-theme-on-surface));
}

.tab-btn.is-active {
  background: rgb(var(--v-theme-surface-container-lowest));
  color: rgb(var(--v-theme-primary));
  font-weight: 700;
  box-shadow: var(--sc-elev-1);
}

.tab-count {
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  display: inline-grid;
  place-items: center;
  background: rgb(var(--v-theme-surface-container-high));
  color: rgb(var(--v-theme-on-surface-variant));
  font-size: 10.5px;
  font-weight: 700;
}

.tab-btn.is-active .tab-count {
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
}

.tab-panel {
  animation: panel-in 0.22s var(--sc-ease);
}

@keyframes panel-in {
  from {
    opacity: 0;
    transform: translateY(5px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.panel-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.panel-title {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
  letter-spacing: -0.02em;
}

.panel-meta {
  font-size: 11.5px;
  font-weight: 600;
  color: rgb(var(--v-theme-on-surface-variant));
  white-space: nowrap;
}

/* 装置卡片 */
.device-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.device-card {
  position: relative;
  padding: 18px 18px 14px;
  border-radius: 22px;
  background: rgb(var(--v-theme-surface-container-lowest));
  border: 1.5px solid var(--sc-card-border);
  box-shadow: var(--sc-elev-1);
  display: flex;
  flex-direction: column;
  transition:
    border-color 0.18s var(--sc-ease),
    box-shadow 0.18s var(--sc-ease),
    transform 0.18s var(--sc-ease);
}

.device-card:hover {
  box-shadow: var(--sc-elev-2);
  transform: translateY(-1px);
}

.device-card.is-current {
  border-color: rgb(var(--v-theme-primary) / 0.55);
  background:
    radial-gradient(360px 180px at 100% 0%, rgb(var(--v-theme-primary-container) / 0.42), transparent 70%),
    rgb(var(--v-theme-surface-container-lowest));
}

.device-card__head {
  display: flex;
  align-items: flex-start;
  gap: 11px;
}

.device-card__icon {
  width: 42px;
  height: 42px;
  flex: 0 0 42px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
}

.device-card__name {
  font-size: 17px;
  font-weight: 750;
  letter-spacing: -0.02em;
  line-height: 1.3;
}

.device-card__code {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 4px;
  min-height: 24px;
}

.device-card__note {
  margin: 12px 0 0;
  min-height: 20px;
  font-size: 12px;
  line-height: 1.6;
  color: rgb(var(--v-theme-on-surface-variant));
}

.device-card__metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 13px;
}

.device-metric {
  padding: 9px 10px;
  border-radius: 13px;
  background: rgb(var(--v-theme-surface-container-low) / 0.8);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.device-metric__label {
  font-size: 10px;
  font-weight: 600;
  color: rgb(var(--v-theme-on-surface-variant));
}

.device-metric__value {
  font-size: 16px;
  font-weight: 750;
  letter-spacing: -0.02em;
  color: rgb(var(--v-theme-on-surface));
  white-space: nowrap;
}

.device-metric__value small {
  font-family: var(--sc-font-sans);
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0;
  color: rgb(var(--v-theme-on-surface-variant));
}

.device-card__foot {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 13px;
  padding-top: 11px;
  border-top: 1px solid var(--sc-card-border);
}

.device-card__current-note {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 650;
  color: rgb(var(--v-theme-primary));
}

/* 数据表格 */
.filter-bar {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 220px));
  gap: 10px;
  margin-bottom: 12px;
}

.filter-bar--single {
  grid-template-columns: minmax(0, 220px);
}

.table-card {
  overflow: hidden;
}

.table-scroll {
  overflow-x: auto;
}

.data-table {
  width: 100%;
  min-width: 720px;
  border-collapse: collapse;
}

.data-table th {
  height: 40px;
  padding: 0 16px;
  background: var(--sc-table-head);
  color: rgb(var(--v-theme-on-surface-variant));
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.03em;
  text-align: left;
  white-space: nowrap;
  border-bottom: 1px solid var(--sc-card-border);
}

.data-table th.th-right,
.data-table td.text-right {
  text-align: right;
}

.data-table th.th-center,
.data-table td.text-center {
  text-align: center;
}

.data-table td {
  padding: 12px 16px;
  border-bottom: 1px solid rgb(var(--v-theme-outline-variant) / 0.45);
  font-size: 12.5px;
  vertical-align: middle;
}

.data-table tbody tr:last-child td {
  border-bottom: none;
}

.data-table tbody tr:hover td {
  background: var(--sc-row-hover);
}

.name-cell {
  display: flex;
  align-items: center;
  gap: 9px;
}

.name-avatar {
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  border-radius: 9px;
  display: inline-grid;
  place-items: center;
  font-size: 12px;
  font-weight: 750;
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
}

.name-avatar.tone-1 {
  background: rgb(var(--v-theme-tertiary-container));
  color: rgb(var(--v-theme-on-tertiary-container));
}

.name-avatar.tone-2 {
  background: rgb(var(--v-theme-secondary-container));
  color: rgb(var(--v-theme-on-secondary-container));
}

.name-avatar.tone-3 {
  background: rgb(var(--v-theme-info-container));
  color: rgb(var(--v-theme-on-info-container));
}

.name-avatar.tone-4 {
  background: rgb(var(--v-theme-success-container));
  color: rgb(var(--v-theme-on-success-container));
}

.name-cell__main {
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.cell-note {
  font-size: 12px;
  line-height: 1.55;
  max-width: 340px;
}

.order-cell {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.order-device {
  font-size: 10.5px;
  color: rgb(var(--v-theme-on-surface-variant));
  padding: 0 4px;
}

.grade-pill {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 9px;
  border-radius: 8px;
  background: rgb(var(--v-theme-surface-container-high));
  color: rgb(var(--v-theme-on-surface));
  font-family: var(--sc-font-mono);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.grade-pill--in {
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
}

.grade-pill--forbidden {
  background: rgb(var(--v-theme-error-container));
  color: rgb(var(--v-theme-on-error-container));
}

.strong {
  font-weight: 700;
}

.strong small {
  font-family: var(--sc-font-sans);
  font-size: 10px;
  font-weight: 600;
  color: rgb(var(--v-theme-on-surface-variant));
}

.row-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
}

.table-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 46px 20px;
  color: rgb(var(--v-theme-on-surface-variant));
  font-size: 13px;
  text-align: center;
}

.table-empty .v-icon {
  color: rgb(var(--v-theme-primary));
  opacity: 0.75;
}

.table-empty span {
  font-size: 11.5px;
  max-width: 46ch;
  line-height: 1.55;
}

@media (max-width: 980px) {
  .device-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  .filter-bar {
    grid-template-columns: minmax(0, 1fr);
  }

  .tabs-bar {
    display: flex;
    width: 100%;
  }

  .tab-btn {
    flex: 1;
    justify-content: center;
    padding: 0 8px;
    font-size: 12px;
  }

  .page-head__actions {
    width: 100%;
  }

  .page-head__actions .v-btn {
    flex: 1;
  }
}
</style>
