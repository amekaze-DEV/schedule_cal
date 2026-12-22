import { invoke } from '@tauri-apps/api/core'
import type { SyncProvider } from '@/core/types'

export interface SyncConfigPayload {
  provider: SyncProvider
  webdav: { url: string; username: string; password: string; remoteDir: string }
  smb: { path: string; username: string; password: string }
  folder: { path: string }
  account: string
  syncCode: string
}

export interface SimpleResult {
  ok?: boolean
  error?: string
  message?: string
  code?: string
  fileName?: string
  updatedAt?: string
  action?: 'pushed' | 'pulled' | 'none'
  envelope?: unknown
  filePath?: string
  canceled?: boolean
}

export interface DesktopApi {
  isDesktop: true
  platform: string
  loadStore: () => Promise<unknown | null>
  saveStore: (store: unknown) => Promise<{ ok: boolean; savedAt?: string }>
  getDataPath: () => Promise<string>
  openDataDir: () => Promise<{ ok: boolean; error?: string }>
  exportXlsx: (payload: { fileName: string; bytes: Uint8Array }) => Promise<SimpleResult>
  exportJson: (payload: { fileName: string; content: string }) => Promise<SimpleResult>
  importJson: () => Promise<SimpleResult & { content?: string }>
  chooseFolder: (initialDir?: string | null) => Promise<{ canceled: boolean; path?: string; error?: string }>
  loadCalendar: () => Promise<unknown | null>
  saveCalendar: (payload: unknown) => Promise<{ ok: boolean; savedAt?: string }>
  syncTest: (config: SyncConfigPayload) => Promise<SimpleResult>
  syncPush: (config: SyncConfigPayload, envelope: unknown) => Promise<SimpleResult>
  syncPull: (config: SyncConfigPayload) => Promise<SimpleResult>
  syncSmart: (config: SyncConfigPayload, envelope: unknown) => Promise<SimpleResult>
  setTitleBarTheme: (theme: 'light' | 'dark') => Promise<{ ok: boolean }>
  getVersion: () => Promise<string>
}

const WEB_STORAGE_KEY = 'schedulecalc.local.v1'
const WEB_CALENDAR_KEY = 'schedulecalc.holidays.v2'

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function createTauriApi(): DesktopApi {
  return {
    isDesktop: true,
    platform: 'win32',
    loadStore: () => invoke('store_load'),
    saveStore: (store) => invoke('store_save', { store }),
    getDataPath: () => invoke('store_path'),
    openDataDir: () => invoke('open_data_dir'),
    exportXlsx: (payload) =>
      invoke('export_xlsx', {
        payload: { fileName: payload.fileName, bytes: Array.from(payload.bytes) },
      }),
    exportJson: (payload) => invoke('export_json', { payload }),
    importJson: () => invoke('import_json'),
    chooseFolder: (initialDir) => invoke('choose_folder', { initialDir: initialDir ?? null }),
    loadCalendar: () => invoke('calendar_load'),
    saveCalendar: (payload) => invoke('calendar_save', { payload }),
    syncTest: (config) => invoke('sync_test', { config }),
    syncPush: (config, envelope) => invoke('sync_push', { config, envelope }),
    syncPull: (config) => invoke('sync_pull', { config }),
    syncSmart: (config, envelope) => invoke('sync_smart', { config, envelope }),
    setTitleBarTheme: (theme) => invoke('set_title_bar_theme', { theme }),
    getVersion: () => invoke('app_version'),
  }
}

let tauriApi: DesktopApi | null = null

export function getDesktopApi(): DesktopApi | null {
  if (typeof window === 'undefined') return null
  if (window.scheduleApi && window.scheduleApi.isDesktop) {
    return window.scheduleApi
  }
  if (isTauri()) {
    if (!tauriApi) tauriApi = createTauriApi()
    return tauriApi
  }
  return null
}

export function isDesktop(): boolean {
  return getDesktopApi() != null
}

export function isElectronPlatform(): boolean {
  return getDesktopApi() != null
}

export async function loadRawStore(): Promise<unknown | null> {
  const api = getDesktopApi()
  if (api) return await api.loadStore()
  try {
    const text = localStorage.getItem(WEB_STORAGE_KEY)
    if (!text) return null
    return JSON.parse(text)
  } catch {
    return null
  }
}

export async function saveRawStore(store: unknown): Promise<void> {
  const api = getDesktopApi()
  if (api) {
    await api.saveStore(store)
    return
  }
  localStorage.setItem(WEB_STORAGE_KEY, JSON.stringify(store))
}

export async function getDataPathLabel(): Promise<string> {
  const api = getDesktopApi()
  if (api) return await api.getDataPath()
  return '浏览器本地存储（localStorage）'
}

export async function openDataDirectory(): Promise<SimpleResult> {
  const api = getDesktopApi()
  if (api) return await api.openDataDir()
  return { ok: false, error: '浏览器预览模式下没有本机数据目录，Windows 客户端数据保存在 %APPDATA%\\ScheduleCalc' }
}

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export async function saveXlsxFile(fileName: string, bytes: Uint8Array): Promise<SimpleResult> {
  const api = getDesktopApi()
  if (api) {
    return await api.exportXlsx({ fileName, bytes })
  }
  triggerBrowserDownload(
    new Blob([bytes as unknown as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    fileName,
  )
  return { canceled: false, filePath: fileName }
}

export async function saveJsonFile(fileName: string, content: string): Promise<SimpleResult> {
  const api = getDesktopApi()
  if (api) {
    return await api.exportJson({ fileName, content })
  }
  triggerBrowserDownload(new Blob([content], { type: 'application/json;charset=utf-8' }), fileName)
  return { canceled: false, filePath: fileName }
}

export async function readJsonFile(): Promise<SimpleResult & { content?: string }> {
  const api = getDesktopApi()
  if (api) return await api.importJson()
  return await new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.style.display = 'none'
    input.onchange = async () => {
      const file = input.files && input.files[0]
      if (!file) {
        resolve({ canceled: true })
        input.remove()
        return
      }
      try {
        const content = await file.text()
        resolve({ canceled: false, filePath: file.name, content })
      } catch (error) {
        resolve({ canceled: false, error: (error as Error).message || '读取文件失败' })
      } finally {
        input.remove()
      }
    }
    input.oncancel = () => {
      resolve({ canceled: true })
      input.remove()
    }
    document.body.appendChild(input)
    input.click()
  })
}

export async function chooseLocalFolder(initialDir?: string): Promise<{ canceled: boolean; path?: string; error?: string }> {
  const api = getDesktopApi()
  if (api) return await api.chooseFolder(initialDir ?? null)
  return { canceled: true, error: '浏览器预览模式无法打开文件夹选择器，请直接填写本地路径' }
}

export async function loadCalendarData(): Promise<unknown | null> {
  const api = getDesktopApi()
  if (api) {
    const data = await api.loadCalendar()
    if (data != null) return data
    // 兼容旧版：桌面端曾把节假日缓存写在 localStorage，首次启动时迁移到 calendar.json
    try {
      const legacy = localStorage.getItem(WEB_CALENDAR_KEY)
      return legacy ? JSON.parse(legacy) : null
    } catch {
      return null
    }
  }
  try {
    const text = localStorage.getItem(WEB_CALENDAR_KEY)
    return text ? JSON.parse(text) : null
  } catch {
    return null
  }
}

export async function saveCalendarData(payload: unknown): Promise<void> {
  const api = getDesktopApi()
  if (api) {
    await api.saveCalendar(payload)
    return
  }
  try {
    localStorage.setItem(WEB_CALENDAR_KEY, JSON.stringify(payload))
  } catch {
    // 浏览器预览模式下缓存写入失败不影响计算
  }
}

const NO_DESKTOP_SYNC: SimpleResult = {
  ok: false,
  error: '同步功能需在 Windows 桌面客户端中使用；浏览器预览可使用数据备份导入/导出',
}

export async function syncTest(config: SyncConfigPayload): Promise<SimpleResult> {
  const api = getDesktopApi()
  if (!api) return NO_DESKTOP_SYNC
  return await api.syncTest(config)
}

export async function syncPush(config: SyncConfigPayload, envelope: unknown): Promise<SimpleResult> {
  const api = getDesktopApi()
  if (!api) return NO_DESKTOP_SYNC
  return await api.syncPush(config, envelope)
}

export async function syncPull(config: SyncConfigPayload): Promise<SimpleResult> {
  const api = getDesktopApi()
  if (!api) return NO_DESKTOP_SYNC
  return await api.syncPull(config)
}

export async function syncSmart(config: SyncConfigPayload, envelope: unknown): Promise<SimpleResult> {
  const api = getDesktopApi()
  if (!api) return NO_DESKTOP_SYNC
  return await api.syncSmart(config, envelope)
}

export async function setTitleBarTheme(theme: 'light' | 'dark'): Promise<void> {
  const api = getDesktopApi()
  if (api) await api.setTitleBarTheme(theme)
}

export async function getAppVersion(): Promise<string> {
  const api = getDesktopApi()
  if (api) return await api.getVersion()
  return '1.2.0'
}
