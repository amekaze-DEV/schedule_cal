<template>
  <v-app>
    <div class="app-frame">
      <div class="window-bar" data-tauri-drag-region @dblclick="isTauriShell && toggleMaximizeWindow()">
        <div class="window-bar__brand" data-tauri-drag-region>
          <span class="window-bar__mark" data-tauri-drag-region>
            <BrandMark :size="22" data-tauri-drag-region />
          </span>
          <span data-tauri-drag-region>排产计算器</span>
        </div>
        <span class="window-bar__divider" data-tauri-drag-region />
        <span class="window-bar__context" data-tauri-drag-region>{{ store.currentDevice?.name }} · {{ store.ui.year }}年{{ store.ui.month }}月</span>
        <div class="window-bar__status" data-tauri-drag-region>
          <span class="window-bar__status-dot" :class="{ 'is-saving': store.saving }" data-tauri-drag-region />
          <span data-tauri-drag-region>{{ savedLabel }}</span>
        </div>
        <div v-if="isTauriShell" class="window-bar__controls">
          <button type="button" class="window-control" title="最小化" aria-label="最小化" @click="minimizeWindow" @dblclick.stop>
            <v-icon icon="mdi-window-minimize" size="15" />
          </button>
          <button type="button" class="window-control" title="最大化 / 还原" aria-label="最大化或还原" @click="toggleMaximizeWindow" @dblclick.stop>
            <v-icon icon="mdi-window-maximize" size="15" />
          </button>
          <button type="button" class="window-control window-control--close" title="关闭" aria-label="关闭" @click="closeWindow" @dblclick.stop>
            <v-icon icon="mdi-close" size="16" />
          </button>
        </div>
        <div v-else class="window-bar__spacer" />
      </div>

      <div class="app-body">
        <aside class="app-rail">
          <router-link to="/calculator" class="rail-brand">
            <span class="rail-brand__mark">
              <BrandMark :size="42" />
            </span>
            <span>
              <span class="rail-brand__name">排产计算器</span>
              <span class="rail-brand__sub" style="display: block">SCHEDULE CALC</span>
            </span>
          </router-link>

          <div class="rail-label">工作台</div>
          <router-link
            v-for="item in primaryNav"
            :key="item.to"
            :to="item.to"
            class="nav-item"
            active-class="is-active"
          >
            <span class="nav-item__icon">
              <v-icon :icon="$route.path === item.to ? item.activeIcon : item.icon" />
            </span>
            <span>{{ item.label }}</span>
            <span v-if="item.to === '/calculator' && store.calc.problemCount > 0" class="nav-item__badge">
              {{ store.calc.problemCount }}
            </span>
          </router-link>

          <div class="rail-label">配置与数据</div>
          <router-link
            v-for="item in secondaryNav"
            :key="item.to"
            :to="item.to"
            class="nav-item"
            active-class="is-active"
          >
            <span class="nav-item__icon">
              <v-icon :icon="$route.path === item.to ? item.activeIcon : item.icon" />
            </span>
            <span>{{ item.label }}</span>
          </router-link>

          <div class="rail-spacer" />

          <div class="rail-context">
            <div class="rail-context__label">当前排程</div>
            <div class="rail-context__value">{{ store.currentDevice?.name }}</div>
            <div class="rail-context__meta">
              {{ store.ui.year }}年{{ store.ui.month }}月 · {{ store.monthStats.workdays }} 个工作日
            </div>
          </div>

          <router-link to="/sync" class="rail-account">
            <span class="rail-account__avatar">{{ accountInitial }}</span>
            <span class="grow">
              <span class="rail-account__name" style="display: block">{{ store.data.sync.account || '未设置 APP 账号' }}</span>
              <span v-if="store.syncReady" class="rail-account__sub" style="display: block">云同步已配置</span>
            </span>
            <v-icon icon="mdi-chevron-right" size="18" />
          </router-link>
        </aside>

        <main ref="mainScroll" class="app-main">
          <router-view v-slot="{ Component }">
            <transition name="page-fade" mode="out-in">
              <component :is="Component" :key="$route.name" />
            </transition>
          </router-view>
        </main>
      </div>

      <nav class="mobile-nav">
        <router-link
          v-for="item in allNav"
          :key="item.to"
          :to="item.to"
          class="mobile-nav__item"
          active-class="is-active"
        >
          <v-icon :icon="$route.path === item.to ? item.activeIcon : item.icon" />
          <span>{{ item.shortLabel || item.label }}</span>
        </router-link>
      </nav>
    </div>

    <v-snackbar v-model="store.toast.show" :color="store.toast.color" :timeout="3800" location="bottom" elevation="0">
      <div class="flex items-center gap-2">
        <v-icon :icon="toastIcon" size="18" />
        <span>{{ store.toast.text }}</span>
      </div>
    </v-snackbar>
  </v-app>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useTheme } from 'vuetify'
import { getCurrentWindow } from '@tauri-apps/api/window'
import BrandMark from '@/components/BrandMark.vue'
import { pad2 } from '@/core/datetime'
import { isTauri } from '@/services/bridge'
import { useAppStore } from '@/stores/app'

const store = useAppStore()
const isTauriShell = isTauri()
const appWindow = isTauriShell ? getCurrentWindow() : null

async function minimizeWindow(): Promise<void> {
  await appWindow?.minimize()
}

async function toggleMaximizeWindow(): Promise<void> {
  await appWindow?.toggleMaximize()
}

async function closeWindow(): Promise<void> {
  await appWindow?.close()
}
const route = useRoute()
const theme = useTheme()
const mainScroll = ref<HTMLElement | null>(null)

const primaryNav = [
  { to: '/calculator', label: '排产计算', shortLabel: '计算', icon: 'mdi-calculator-variant-outline', activeIcon: 'mdi-calculator-variant' },
  { to: '/calendar', label: '工作日历', shortLabel: '日历', icon: 'mdi-calendar-month-outline', activeIcon: 'mdi-calendar-month' },
]

const secondaryNav = [
  { to: '/data', label: '数据管理', shortLabel: '数据', icon: 'mdi-database-outline', activeIcon: 'mdi-database' },
  { to: '/sync', label: '同步与备份', shortLabel: '同步', icon: 'mdi-cloud-sync-outline', activeIcon: 'mdi-cloud-sync' },
  { to: '/settings', label: '系统设置', shortLabel: '设置', icon: 'mdi-tune-variant', activeIcon: 'mdi-tune' },
]

const allNav = [...primaryNav, ...secondaryNav]

const savedLabel = computed(() => {
  if (store.saving) return '正在保存…'
  if (store.loadError) return '已载入示例数据'
  if (!store.savedAt) return '已自动保存'
  const date = new Date(store.savedAt)
  return `已自动保存 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
})

const accountInitial = computed(() => {
  const account = store.data.sync.account.trim()
  if (!account) return '访'
  return account.slice(0, 1).toUpperCase()
})

const toastIcon = computed(() => {
  if (store.toast.color === 'error') return 'mdi-alert-circle-outline'
  if (store.toast.color === 'warning') return 'mdi-alert-outline'
  if (store.toast.color === 'info') return 'mdi-information-outline'
  return 'mdi-check-circle-outline'
})

watch(
  () => store.effectiveTheme,
  (value) => {
    void theme.change(value)
  },
  { immediate: true },
)

watch(
  () => route.fullPath,
  async () => {
    await nextTick()
    mainScroll.value?.scrollTo({ top: 0, behavior: 'auto' })
  },
)
</script>

<style>
@media (max-width: 900px) {
  .v-snackbar {
    margin-bottom: 76px;
  }
}
</style>
