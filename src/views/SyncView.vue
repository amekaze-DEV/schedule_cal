<template>
  <div class="page sync-page">
    <header class="page-head">
      <div>
        <div class="eyebrow">Sync &amp; Backup</div>
        <h1 class="page-title">同步与备份</h1>
      </div>
      <div class="page-head__actions">
        <span class="sc-chip" :class="store.syncReady ? 'sc-chip--ok' : 'sc-chip--info'">
          <v-icon :icon="store.syncReady ? 'mdi-cloud-check-outline' : 'mdi-cloud-off-outline'" size="14" />
          {{ store.syncReady ? '同步账号已就绪' : '同步账号待设置' }}
        </span>
      </div>
    </header>

    <div class="sync-layout">
      <div class="sync-main">
        <section class="md-card account-card">
          <div class="md-card__header">
            <h2 class="md-card__title">APP 账号</h2>
            <span class="account-badge"><v-icon icon="mdi-account-key-outline" size="18" /></span>
          </div>
          <div class="md-card__body">
            <div class="form-row-2">
              <v-text-field
                v-model="account"
                label="APP 账号 *"
                placeholder="例如：team-a 或姓名拼音"
                prepend-inner-icon="mdi-account-outline"
                autocomplete="off"
              />
              <v-text-field
                v-model="syncCode"
                label="同步识别码 *"
                placeholder="例如：shift-2026"
                prepend-inner-icon="mdi-key-outline"
                autocomplete="off"
              />
            </div>
          </div>
        </section>

        <section class="md-card method-card">
          <div class="md-card__header">
            <h2 class="md-card__title">同步方式</h2>
          </div>
          <div class="md-card__body">
            <div class="provider-grid">
              <button
                v-for="provider in providers"
                :key="provider.key"
                type="button"
                class="provider-card"
                :class="{ 'is-active': store.data.sync.provider === provider.key }"
                @click="store.updateSync({ provider: provider.key })"
              >
                <span class="provider-card__icon"><v-icon :icon="provider.icon" size="20" /></span>
                <span class="provider-card__body">
                  <span class="provider-card__title">{{ provider.label }}</span>
                </span>
                <span class="provider-card__check">
                  <v-icon v-if="store.data.sync.provider === provider.key" icon="mdi-check-circle" size="18" />
                </span>
              </button>
            </div>

            <div v-if="store.data.sync.provider === 'webdav'" class="method-fields">
              <v-text-field
                v-model="webdavUrl"
                label="WebDAV 服务地址 *"
                placeholder="https://dav.jianguoyun.com/dav/"
                prepend-inner-icon="mdi-link-variant"
              />
              <div class="form-row-2">
                <v-text-field v-model="webdavUsername" label="用户名" placeholder="WebDAV 登录账号" autocomplete="off" />
                <v-text-field
                  v-model="webdavPassword"
                  label="应用密码"
                  :type="showPassword ? 'text' : 'password'"
                  :append-inner-icon="showPassword ? 'mdi-eye-off-outline' : 'mdi-eye-outline'"
                  autocomplete="new-password"
                  @click:append-inner="showPassword = !showPassword"
                />
              </div>
              <v-text-field v-model="webdavRemoteDir" label="远程目录" placeholder="ScheduleCalc" prepend-inner-icon="mdi-folder-network-outline" />
            </div>

            <div v-else-if="store.data.sync.provider === 'smb'" class="method-fields">
              <div class="folder-row">
                <v-text-field
                  v-model="smbPath"
                  label="SMB 共享路径 *"
                  placeholder="\\192.168.1.10\share\ScheduleCalc 或 smb://server/share/ScheduleCalc"
                  prepend-inner-icon="mdi-lan-connect"
                />
                <v-btn variant="tonal" color="primary" prepend-icon="mdi-folder-open-outline" :loading="testing" @click="chooseSmbFolder">
                  选择目录
                </v-btn>
              </div>
              <div class="form-row-2">
                <v-text-field
                  v-model="smbUsername"
                  label="用户名"
                  placeholder="共享账号（留空使用当前 Windows 账号）"
                  prepend-inner-icon="mdi-account-outline"
                  autocomplete="off"
                />
                <v-text-field
                  v-model="smbPassword"
                  label="密码"
                  :type="showPassword ? 'text' : 'password'"
                  :append-inner-icon="showPassword ? 'mdi-eye-off-outline' : 'mdi-eye-outline'"
                  autocomplete="new-password"
                  @click:append-inner="showPassword = !showPassword"
                />
              </div>
            </div>

            <div v-else class="method-fields">
              <div class="folder-row">
                <v-text-field
                  v-model="folderPath"
                  label="本地同步目录 *"
                  placeholder="例如：C:\Users\你\OneDrive\ScheduleCalc"
                  prepend-inner-icon="mdi-folder-sync-outline"
                />
                <v-btn variant="tonal" color="primary" prepend-icon="mdi-folder-open-outline" @click="chooseFolder">选择文件夹</v-btn>
              </div>
            </div>

            <div class="method-actions">
              <v-btn variant="outlined" color="primary" prepend-icon="mdi-connection" :loading="testing" :disabled="store.syncing" @click="doTest">
                测试连接
              </v-btn>
              <div v-if="testResult" class="inline-result" :class="`inline-result--${testResult.tone}`">
                <v-icon :icon="testResult.tone === 'ok' ? 'mdi-check-circle-outline' : 'mdi-alert-circle-outline'" size="16" />
                <span>{{ testResult.text }}</span>
              </div>
            </div>
          </div>
        </section>

        <section class="md-card actions-card">
          <div class="md-card__header">
            <h2 class="md-card__title">同步操作</h2>
          </div>
          <div class="md-card__body">
            <div class="sync-buttons">
              <v-btn
                variant="flat"
                color="primary"
                prepend-icon="mdi-sync"
                :loading="store.syncing"
                :disabled="!store.syncReady || testing"
                @click="doSmart"
              >
                智能同步
              </v-btn>
              <v-btn
                variant="tonal"
                color="primary"
                prepend-icon="mdi-cloud-upload-outline"
                :disabled="!store.syncReady || store.syncing || testing"
                @click="pushConfirmOpen = true"
              >
                上传到云端
              </v-btn>
              <v-btn
                variant="tonal"
                color="secondary"
                prepend-icon="mdi-cloud-download-outline"
                :disabled="!store.syncReady || store.syncing || testing"
                @click="pullConfirmOpen = true"
              >
                从云端恢复
              </v-btn>
            </div>
            <div v-if="syncResult" class="inline-result inline-result--block" :class="`inline-result--${syncResult.tone}`">
              <v-icon :icon="syncResult.tone === 'ok' ? 'mdi-check-circle-outline' : syncResult.tone === 'error' ? 'mdi-alert-circle-outline' : 'mdi-information-outline'" size="17" />
              <span>{{ syncResult.text }}</span>
            </div>

            <div class="sync-meta">
              <div class="sync-meta__item">
                <span>最近同步</span>
                <b>{{ store.data.sync.lastSyncAt ? formatDateTimeFull(new Date(store.data.sync.lastSyncAt)) : '尚未同步' }}</b>
              </div>
              <div class="sync-meta__item">
                <span>本机数据修改时间</span>
                <b>{{ localUpdatedLabel }}</b>
              </div>
              <div class="sync-meta__item">
                <span>云端文件</span>
                <b class="mono">{{ store.remoteFileNamePreview }}</b>
              </div>
            </div>
          </div>
        </section>
      </div>

      <aside class="sync-side">
        <section class="md-card backup-card">
          <div class="md-card__header">
            <h2 class="md-card__title">数据导入与导出</h2>
          </div>
          <div class="md-card__body">
            <div class="backup-stats">
              <div class="backup-stat"><span>装置</span><b class="mono">{{ store.dataStats.devices }}</b></div>
              <div class="backup-stat"><span>牌号</span><b class="mono">{{ store.dataStats.grades }}</b></div>
              <div class="backup-stat"><span>切换规则</span><b class="mono">{{ store.dataStats.transitions }}</b></div>
              <div class="backup-stat"><span>负面规则</span><b class="mono">{{ store.dataStats.negatives }}</b></div>
              <div class="backup-stat"><span>排程月份</span><b class="mono">{{ store.dataStats.schedules }}</b></div>
              <div class="backup-stat"><span>排程行数</span><b class="mono">{{ store.dataStats.rows }}</b></div>
            </div>

            <div class="backup-actions">
              <button type="button" class="backup-action" @click="doExportBackup">
                <span class="backup-action__icon"><v-icon icon="mdi-download-outline" size="20" /></span>
                <span class="backup-action__text">
                  <b>导出数据备份</b>
                </span>
                <v-icon icon="mdi-chevron-right" size="18" />
              </button>
              <button type="button" class="backup-action" @click="doImportBackup">
                <span class="backup-action__icon backup-action__icon--tertiary"><v-icon icon="mdi-upload-outline" size="20" /></span>
                <span class="backup-action__text">
                  <b>导入数据备份</b>
                </span>
                <v-icon icon="mdi-chevron-right" size="18" />
              </button>
            </div>
          </div>
        </section>

        <section class="md-card storage-card">
          <div class="md-card__header">
            <h2 class="md-card__title">本机数据存储</h2>
          </div>
          <div class="md-card__body">
            <div class="path-box">
              <span class="path-box__label">数据目录位置</span>
              <code class="path-box__value">{{ store.storagePath || '正在读取…' }}</code>
            </div>
            <div class="storage-actions">
              <v-btn variant="tonal" color="primary" size="small" prepend-icon="mdi-folder-open-outline" @click="store.openDataFolder()">
                打开数据目录
              </v-btn>
              <span class="storage-note">
                最近保存：{{ store.savedAt ? formatDateTimeFull(new Date(store.savedAt)) : '—' }}
              </span>
            </div>
          </div>
        </section>
      </aside>
    </div>

    <ConfirmDialog
      v-model="pushConfirmOpen"
      title="上传本机数据到云端？"
      :message="pushMessage"
      confirm-text="确认上传"
      icon="mdi-cloud-upload-outline"
      @confirm="confirmPush"
    />
    <ConfirmDialog
      v-model="pullConfirmOpen"
      title="从云端恢复数据？"
      :message="pullMessage"
      confirm-text="读取云端数据"
      icon="mdi-cloud-download-outline"
      @confirm="confirmPull"
    />
    <ConfirmDialog
      v-model="remoteRestoreOpen"
      :title="restoreDialogTitle"
      :message="remoteRestoreMessage"
      confirm-text="恢复云端数据"
      confirm-color="primary"
      icon="mdi-cloud-download-outline"
      @update:model-value="onRemoteRestoreToggle"
      @confirm="confirmRemoteRestore"
    />
    <ConfirmDialog
      v-model="importConfirmOpen"
      title="导入数据备份？"
      :message="importMessage"
      confirm-text="覆盖并导入"
      confirm-color="error"
      icon="mdi-database-import-outline"
      warn
      @update:model-value="onImportToggle"
      @confirm="confirmImport"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import ConfirmDialog from '@/components/dialogs/ConfirmDialog.vue'
import { formatDateTimeFull, formatRelativeTime } from '@/core/datetime'
import type { ImportPreview } from '@/stores/app'
import type { SyncEnvelope, SyncProvider } from '@/core/types'
import { useAppStore } from '@/stores/app'

const store = useAppStore()

const providers: { key: SyncProvider; label: string; icon: string }[] = [
  { key: 'webdav', label: 'WebDAV', icon: 'mdi-cloud-outline' },
  { key: 'smb', label: 'SMB 共享', icon: 'mdi-lan-connect' },
  { key: 'folder', label: '同步至本地文件夹', icon: 'mdi-folder-sync-outline' },
]

const showPassword = ref(false)
const testing = ref(false)
const testResult = ref<{ tone: 'ok' | 'error'; text: string } | null>(null)
const syncResult = ref<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null)

const account = computed({
  get: () => store.data.sync.account,
  set: (value: string) => store.updateSync({ account: value ?? '' }),
})
const syncCode = computed({
  get: () => store.data.sync.syncCode,
  set: (value: string) => store.updateSync({ syncCode: value ?? '' }),
})
const webdavUrl = computed({
  get: () => store.data.sync.webdav.url,
  set: (value: string) => store.updateSync({ webdav: { ...store.data.sync.webdav, url: value ?? '' } }),
})
const webdavUsername = computed({
  get: () => store.data.sync.webdav.username,
  set: (value: string) => store.updateSync({ webdav: { ...store.data.sync.webdav, username: value ?? '' } }),
})
const webdavPassword = computed({
  get: () => store.data.sync.webdav.password,
  set: (value: string) => store.updateSync({ webdav: { ...store.data.sync.webdav, password: value ?? '' } }),
})
const webdavRemoteDir = computed({
  get: () => store.data.sync.webdav.remoteDir,
  set: (value: string) => store.updateSync({ webdav: { ...store.data.sync.webdav, remoteDir: value ?? '' } }),
})
const smbPath = computed({
  get: () => store.data.sync.smb.path,
  set: (value: string) => store.updateSync({ smb: { ...store.data.sync.smb, path: value ?? '' } }),
})
const smbUsername = computed({
  get: () => store.data.sync.smb.username,
  set: (value: string) => store.updateSync({ smb: { ...store.data.sync.smb, username: value ?? '' } }),
})
const smbPassword = computed({
  get: () => store.data.sync.smb.password,
  set: (value: string) => store.updateSync({ smb: { ...store.data.sync.smb, password: value ?? '' } }),
})
const folderPath = computed({
  get: () => store.data.sync.folder.path,
  set: (value: string) => store.updateSync({ folder: { path: value ?? '' } }),
})

const localUpdatedLabel = computed(() => {
  const date = new Date(store.data.meta.updatedAt)
  return Number.isNaN(date.getTime()) ? '—' : formatDateTimeFull(date)
})

const pushConfirmOpen = ref(false)
const pullConfirmOpen = ref(false)
const remoteRestoreOpen = ref(false)
const restoreMode = ref<'smart' | 'pull'>('smart')
const importConfirmOpen = ref(false)
const pendingRemote = ref<SyncEnvelope | null>(null)
const importPreview = ref<ImportPreview | null>(null)

const pushMessage = computed(() => {
  const label = providers.find((p) => p.key === store.data.sync.provider)?.label ?? '同步服务'
  return `将把本机当前数据（${store.dataStats.devices} 个装置、${store.dataStats.grades} 个牌号、${store.dataStats.rows} 行排程）上传到${label}：\n${store.remoteFileNamePreview}\n\n如云端已存在同一文件，将被本机数据覆盖；若云端数据属于其他账号或识别码不匹配，将拒绝上传。`
})

const pullMessage = computed(() => {
  const label = providers.find((p) => p.key === store.data.sync.provider)?.label ?? '同步服务'
  return `将从${label}读取 ${store.remoteFileNamePreview}，核对账号与识别码后，再确认是否用它覆盖本机数据。建议先导出数据备份。`
})

const restoreDialogTitle = computed(() => (restoreMode.value === 'smart' ? '云端数据较新，是否恢复到本机？' : '确认恢复云端数据？'))

const remoteRestoreMessage = computed(() => {
  const envelope = pendingRemote.value
  if (!envelope) return ''
  const remoteTime = Number.isNaN(new Date(envelope.updatedAt).getTime()) ? '未知' : formatDateTimeFull(new Date(envelope.updatedAt))
  const deviceCount = envelope.data?.devices?.length ?? 0
  const gradeCount = envelope.data?.grades?.length ?? 0
  return `云端数据修改时间：${remoteTime}\n本机数据修改时间：${localUpdatedLabel.value}\n云端包含 ${deviceCount} 个装置、${gradeCount} 个牌号。\n\n恢复后将覆盖本机装置、牌号、切换规则、负面清单与排程；本机 APP 账号、同步方式与密码会保留。建议先导出备份。`
})

const importMessage = computed(() => {
  const preview = importPreview.value
  if (!preview?.data) return ''
  const data = preview.data
  const scheduleCount = Object.keys(data.schedules ?? {}).length
  const exported = preview.exportedAt && !Number.isNaN(new Date(preview.exportedAt).getTime()) ? formatDateTimeFull(new Date(preview.exportedAt)) : '未知'
  return `备份时间：${exported}\n包含 ${data.devices.length} 个装置、${data.grades.length} 个牌号、${data.transitions.length} 条切换规则、${data.negativeList.length} 条负面规则、${scheduleCount} 份排程。\n\n导入后将覆盖本机全部业务数据（本机 APP 账号与同步设置会保留）。此操作不可撤销，建议先导出当前备份。`
})

function onRemoteRestoreToggle(value: boolean): void {
  if (!value) {
    pendingRemote.value = null
    if (syncResult.value?.tone === 'info') {
      syncResult.value = { tone: 'info', text: '已取消恢复，本机与云端数据均未改变' }
    }
  }
}

function onImportToggle(value: boolean): void {
  if (!value) importPreview.value = null
}

async function chooseFolder(): Promise<void> {
  const picked = await store.chooseSyncFolder()
  if (picked) folderPath.value = picked
}

async function chooseSmbFolder(): Promise<void> {
  if (!smbPath.value.trim()) {
    store.notify('请先填写 SMB 共享路径（如 \\\\服务器\\共享名），再选择目录', 'info')
    return
  }
  testing.value = true
  testResult.value = null
  try {
    const result = await store.runSyncTest()
    if (!result.ok) {
      testResult.value = { tone: 'error', text: result.error || 'SMB 连接失败，无法浏览共享目录' }
      return
    }
    const picked = await store.chooseSyncFolder(smbPath.value.trim())
    if (picked) smbPath.value = picked
  } finally {
    testing.value = false
  }
}

async function doTest(): Promise<void> {
  testResult.value = null
  testing.value = true
  try {
    const result = await store.runSyncTest()
    if (result.ok) {
      testResult.value = { tone: 'ok', text: result.message || '连接成功' }
    } else {
      testResult.value = { tone: 'error', text: result.error || '连接测试失败' }
    }
  } finally {
    testing.value = false
  }
}

async function confirmPush(): Promise<void> {
  pushConfirmOpen.value = false
  syncResult.value = null
  const result = await store.runSyncPush()
  if (result.ok) {
    syncResult.value = { tone: 'ok', text: result.message || '已上传到云端' }
    store.notify(result.message || '已上传到云端', 'success')
  } else {
    syncResult.value = { tone: 'error', text: result.error || '上传失败' }
    store.notify(result.error || '上传失败', 'error')
  }
}

async function confirmPull(): Promise<void> {
  pullConfirmOpen.value = false
  syncResult.value = null
  const result = await store.runSyncPull()
  if (!result.ok) {
    syncResult.value = { tone: 'error', text: result.error || '读取云端数据失败' }
    store.notify(result.error || '读取云端数据失败', 'error')
    return
  }
  if (result.envelope) {
    pendingRemote.value = result.envelope as SyncEnvelope
    restoreMode.value = 'pull'
    remoteRestoreOpen.value = true
    syncResult.value = { tone: 'info', text: '已读取云端数据，请确认是否恢复到本机' }
  }
}

async function doSmart(): Promise<void> {
  syncResult.value = null
  const result = await store.runSyncSmart()
  if (!result.ok) {
    syncResult.value = { tone: 'error', text: result.error || '同步失败' }
    store.notify(result.error || '同步失败', 'error')
    return
  }
  if (result.action === 'pulled' && result.envelope) {
    pendingRemote.value = result.envelope as SyncEnvelope
    restoreMode.value = 'smart'
    remoteRestoreOpen.value = true
    syncResult.value = { tone: 'info', text: '云端数据较新，请确认是否恢复到本机' }
    return
  }
  syncResult.value = { tone: 'ok', text: result.message || '同步完成' }
  store.notify(result.message || '同步完成', 'success')
}

function confirmRemoteRestore(): void {
  const envelope = pendingRemote.value
  if (!envelope?.data) {
    remoteRestoreOpen.value = false
    return
  }
  try {
    store.applyPulledData(envelope.data)
    const label = envelope.updatedAt && !Number.isNaN(new Date(envelope.updatedAt).getTime()) ? formatDateTimeFull(new Date(envelope.updatedAt)) : '未知时间'
    syncResult.value = { tone: 'ok', text: `已恢复云端数据（${label}），本机同步设置已保留` }
    store.notify('已从云端恢复数据', 'success')
  } catch (e) {
    syncResult.value = { tone: 'error', text: `恢复失败：${(e as Error).message || '数据格式异常'}` }
    store.notify('恢复失败', 'error')
  } finally {
    remoteRestoreOpen.value = false
    pendingRemote.value = null
  }
}

async function doExportBackup(): Promise<void> {
  const result = await store.exportBackup()
  if (result.canceled) return
  if (result.error) {
    store.notify(result.error, 'error')
    return
  }
  store.notify(result.filePath ? `已导出数据备份：${result.filePath}` : '已导出数据备份', 'success')
}

async function doImportBackup(): Promise<void> {
  const preview = await store.readImportFile()
  if (!preview.ok) {
    if (preview.error) store.notify(preview.error, 'error')
    return
  }
  importPreview.value = preview
  importConfirmOpen.value = true
}

function confirmImport(): void {
  const preview = importPreview.value
  if (!preview?.data) {
    importConfirmOpen.value = false
    return
  }
  try {
    store.applyImportedData(preview.data, true)
    store.notify('已导入数据备份，本机同步设置已保留', 'success')
  } catch (e) {
    store.notify((e as Error).message || '导入失败', 'error')
  } finally {
    importConfirmOpen.value = false
    importPreview.value = null
  }
}
</script>

<style scoped>
.sync-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 380px;
  gap: 16px;
  align-items: start;
}

.sync-main,
.sync-side {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.account-badge {
  width: 38px;
  height: 38px;
  border-radius: 13px;
  display: grid;
  place-items: center;
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
  flex: 0 0 38px;
}

.provider-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
  margin-bottom: 16px;
}

.provider-card {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 11px 10px;
  border-radius: 16px;
  border: 1.5px solid var(--sc-card-border);
  background: rgb(var(--v-theme-surface-container-low) / 0.55);
  color: rgb(var(--v-theme-on-surface));
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  position: relative;
  transition:
    border-color 0.16s var(--sc-ease),
    background 0.16s var(--sc-ease),
    transform 0.16s var(--sc-ease);
}

.provider-card:hover {
  background: rgb(var(--v-theme-surface-container-low));
  transform: translateY(-1px);
}

.provider-card.is-active {
  border-color: rgb(var(--v-theme-primary));
  background: rgb(var(--v-theme-primary-container) / 0.45);
}

.provider-card__icon {
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: rgb(var(--v-theme-surface-container-high));
  color: rgb(var(--v-theme-on-surface-variant));
}

.provider-card.is-active .provider-card__icon {
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}

.provider-card__body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.provider-card__title {
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1.3;
}

.provider-card__check {
  position: absolute;
  top: 7px;
  right: 7px;
  color: rgb(var(--v-theme-primary));
  line-height: 0;
}

.method-fields {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.folder-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.method-fields .form-row-2 {
  gap: 12px;
}

.folder-row .v-input {
  flex: 1;
}

.folder-row .v-btn {
  margin-top: 5px;
  flex: 0 0 auto;
}

.method-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 14px;
}

.inline-result {
  display: inline-flex;
  align-items: flex-start;
  gap: 5px;
  padding: 7px 10px;
  border-radius: 11px;
  font-size: 11.5px;
  line-height: 1.5;
}

.inline-result--block {
  display: flex;
  margin-top: 12px;
  padding: 10px 12px;
  font-size: 12px;
}

.inline-result--ok {
  background: rgb(var(--v-theme-success-container) / 0.65);
  color: rgb(var(--v-theme-on-success-container));
}

.inline-result--error {
  background: rgb(var(--v-theme-error-container) / 0.65);
  color: rgb(var(--v-theme-on-error-container));
}

.inline-result--info {
  background: rgb(var(--v-theme-surface-container-low));
  color: rgb(var(--v-theme-on-surface-variant));
}

.inline-result .v-icon {
  flex: 0 0 auto;
  margin-top: 1px;
}

.sync-buttons {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
}

.sync-meta {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 15px;
  padding-top: 13px;
  border-top: 1px solid var(--sc-card-border);
}

.sync-meta__item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.sync-meta__item span {
  font-size: 10px;
  font-weight: 600;
  color: rgb(var(--v-theme-on-surface-variant));
}

.sync-meta__item b {
  font-size: 11.5px;
  font-weight: 650;
  color: rgb(var(--v-theme-on-surface));
  overflow-wrap: anywhere;
}

.backup-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
  margin-bottom: 14px;
}

.backup-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 12px;
  background: rgb(var(--v-theme-surface-container-low));
}

.backup-stat span {
  font-size: 10px;
  font-weight: 600;
  color: rgb(var(--v-theme-on-surface-variant));
}

.backup-stat b {
  font-size: 16px;
  font-weight: 750;
  letter-spacing: -0.02em;
  color: rgb(var(--v-theme-on-surface));
}

.backup-actions {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.backup-action {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border: 1px solid transparent;
  border-radius: 14px;
  background: transparent;
  color: rgb(var(--v-theme-on-surface));
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background 0.15s var(--sc-ease),
    border-color 0.15s var(--sc-ease);
}

.backup-action:hover:not(:disabled) {
  background: rgb(var(--v-theme-surface-container-low));
  border-color: var(--sc-card-border);
}

.backup-action:disabled {
  opacity: 0.6;
  cursor: default;
}

.backup-action__icon {
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  background: rgb(var(--v-theme-primary-container));
  color: rgb(var(--v-theme-on-primary-container));
}

.backup-action__icon--tertiary {
  background: rgb(var(--v-theme-tertiary-container));
  color: rgb(var(--v-theme-on-tertiary-container));
}

.backup-action__icon--success {
  background: rgb(var(--v-theme-success-container));
  color: rgb(var(--v-theme-on-success-container));
}

.backup-action__text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.backup-action__text b {
  font-size: 12.5px;
  font-weight: 700;
}

.backup-action__text small {
  font-size: 10.5px;
  line-height: 1.45;
  color: rgb(var(--v-theme-on-surface-variant));
}

.backup-action > .v-icon {
  color: rgb(var(--v-theme-on-surface-variant));
  flex: 0 0 auto;
}

.path-box {
  padding: 10px 12px;
  border-radius: 12px;
  background: rgb(var(--v-theme-surface-container-low));
}

.path-box__label {
  display: block;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: rgb(var(--v-theme-on-surface-variant));
  margin-bottom: 4px;
}

.path-box__value {
  display: block;
  font-family: var(--sc-font-mono);
  font-size: 11.5px;
  line-height: 1.55;
  color: rgb(var(--v-theme-on-surface));
  overflow-wrap: anywhere;
  user-select: all;
}

.storage-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
}

.storage-note {
  font-size: 10.5px;
  color: rgb(var(--v-theme-on-surface-variant));
}

@media (max-width: 1120px) {
  .sync-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .sync-side {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }
}

@media (max-width: 760px) {
  .provider-grid,
  .sync-side {
    grid-template-columns: minmax(0, 1fr);
  }

  .sync-meta {
    grid-template-columns: minmax(0, 1fr);
  }

  .folder-row {
    flex-direction: column;
  }

  .folder-row .v-btn {
    margin-top: 0;
    width: 100%;
  }
}
</style>
