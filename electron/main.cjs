const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const sync = require('./sync.cjs')

const isDev = !!process.env.VITE_DEV_SERVER_URL
const isSmoke = process.env.SCHEDULECAL_SMOKE === '1'

// 用户数据固定落盘在 %APPDATA%\ScheduleCalc，便于单文件免安装客户端升级与备份
const dataDir = process.env.SCHEDULECAL_USER_DATA
  ? path.resolve(process.env.SCHEDULECAL_USER_DATA)
  : path.join(process.env.APPDATA || app.getPath('appData'), 'ScheduleCalc')
fs.mkdirSync(dataDir, { recursive: true })
app.setPath('userData', dataDir)
app.setName('ScheduleCalc')
app.commandLine.appendSwitch('lang', 'zh-CN')

const dataFile = path.join(dataDir, 'data.json')
const schedulesFile = path.join(dataDir, 'schedules.json')
const calendarFile = path.join(dataDir, 'calendar.json')
let saveChain = Promise.resolve()

function atomicWriteJson(target, value) {
  saveChain = saveChain
    .catch(() => {})
    .then(async () => {
      const temp = `${target}.tmp-${process.pid}-${Date.now()}`
      await fsp.writeFile(temp, JSON.stringify(value, null, 2), 'utf8')
      await fsp.rename(temp, target)
    })
  return saveChain
}

async function readJsonIfExists(target) {
  try {
    const content = await fsp.readFile(target, 'utf8')
    return JSON.parse(content.replace(/^\uFEFF/, ''))
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    throw error
  }
}

/** 将内存中的完整数据拆分为 data.json（主数据）与 schedules.json（排程记录） */
function splitStore(store) {
  const data = (store && store.data) || {}
  const { schedules, ...masterData } = data
  const master = {
    ...masterData,
    ui: (store && store.ui) || null,
  }
  const schedulesPayload = {
    schemaVersion: 1,
    updatedAt: (masterData.meta && masterData.meta.updatedAt) || null,
    schedules: schedules || {},
  }
  return { master, schedulesPayload }
}

/** 从 data.json 与 schedules.json 合并出前端使用的完整结构，兼容旧版单文件格式 */
async function composeStore() {
  const master = await readJsonIfExists(dataFile)
  if (!master) return null
  if (master.data && typeof master.data === 'object' && Object.prototype.hasOwnProperty.call(master, 'ui')) {
    return master
  }
  const schedulesPayload = (await readJsonIfExists(schedulesFile)) || {}
  const { ui, ...masterData } = master
  return {
    schemaVersion: 1,
    data: { ...masterData, schedules: schedulesPayload.schedules || {} },
    ui: ui || null,
  }
}

function createWindow() {
  const isMac = process.platform === 'darwin'
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png')
  const windowOptions = {
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 720,
    show: false,
    backgroundColor: '#F5FBF8',
    title: '排产计算器',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    titleBarOverlay: isMac
      ? undefined
      : {
          color: '#EFF5F2',
          symbolColor: '#3F4946',
          height: 40,
        },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  }
  if (fs.existsSync(iconPath)) windowOptions.icon = iconPath
  const win = new BrowserWindow(windowOptions)

  win.setMenuBarVisibility(false)
  if (win.setMenu) win.setMenu(null)

  let shown = false
  const showWindow = () => {
    if (shown || win.isDestroyed()) return
    shown = true
    win.show()
    win.focus()
  }
  win.once('ready-to-show', showWindow)
  // 兜底：即使页面加载较慢，也在 4 秒后显示窗口，避免用户误以为程序未启动
  setTimeout(showWindow, 4000)

  const logStartupError = (label, detail) => {
    try {
      const line = `[${new Date().toISOString()}] ${label}: ${detail}\n`
      fs.appendFileSync(path.join(dataDir, 'startup.log'), line, 'utf8')
    } catch {
      // 忽略日志写入失败
    }
  }
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    logStartupError('did-fail-load', `${errorCode} ${errorDescription} ${validatedURL}`)
    showWindow()
  })
  win.webContents.on('render-process-gone', (_event, details) => {
    logStartupError('render-process-gone', `${details.reason} exitCode=${details.exitCode}`)
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? process.env.VITE_DEV_SERVER_URL : 'file://'
    if (!url.startsWith(allowed)) {
      event.preventDefault()
      if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    }
  })

  if (isDev) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  win.webContents.once('did-finish-load', () => {
    if (isSmoke) {
      require('./smoke.cjs').runSmoke(win, app)
    }
  })

  return win
}

function registerIpc() {
  ipcMain.handle('store:load', async () => {
    try {
      return await composeStore()
    } catch (error) {
      // 数据文件损坏时先保留副本，避免被示例数据直接覆盖后无法恢复
      try {
        const content = await fsp.readFile(dataFile, 'utf8')
        const backup = path.join(dataDir, `data.corrupt-${Date.now()}.json`)
        await fsp.writeFile(backup, content, 'utf8')
      } catch {
        // 忽略副本写入失败
      }
      throw error
    }
  })

  ipcMain.handle('store:save', async (_event, store) => {
    const { master, schedulesPayload } = splitStore(store)
    await atomicWriteJson(dataFile, master)
    await atomicWriteJson(schedulesFile, schedulesPayload)
    return { ok: true, savedAt: new Date().toISOString() }
  })

  ipcMain.handle('store:path', async () => dataDir)

  ipcMain.handle('calendar:load', async () => {
    try {
      return await readJsonIfExists(calendarFile)
    } catch {
      return null
    }
  })

  ipcMain.handle('calendar:save', async (_event, payload) => {
    await atomicWriteJson(calendarFile, payload)
    return { ok: true, savedAt: new Date().toISOString() }
  })

  ipcMain.handle('store:openDir', async () => {
    const error = await shell.openPath(dataDir)
    return { ok: !error, error: error || undefined }
  })

  ipcMain.handle('dialog:exportXlsx', async (_event, payload) => {
    try {
      if (process.env.SCHEDULECAL_SMOKE_EXPORT_XLSX) {
        await fsp.writeFile(process.env.SCHEDULECAL_SMOKE_EXPORT_XLSX, Buffer.from(payload.bytes))
        return { canceled: false, filePath: process.env.SCHEDULECAL_SMOKE_EXPORT_XLSX }
      }
      const fileName = String(payload?.fileName || '排产计算.xlsx').replace(/[\\/:*?"<>|]/g, '_')
      const result = await dialog.showSaveDialog({
        title: '导出排产计算 XLSX',
        defaultPath: path.join(app.getPath('documents'), fileName),
        filters: [{ name: 'Excel 工作簿', extensions: ['xlsx'] }],
      })
      if (result.canceled || !result.filePath) return { canceled: true }
      await fsp.writeFile(result.filePath, Buffer.from(payload.bytes))
      return { canceled: false, filePath: result.filePath }
    } catch (error) {
      return { canceled: false, error: (error && error.message) || '导出失败' }
    }
  })

  ipcMain.handle('dialog:exportJson', async (_event, payload) => {
    try {
      const fileName = String(payload?.fileName || '排产计算器_数据备份.json').replace(/[\\/:*?"<>|]/g, '_')
      const result = await dialog.showSaveDialog({
        title: '导出数据备份',
        defaultPath: path.join(app.getPath('documents'), fileName),
        filters: [{ name: 'JSON 数据备份', extensions: ['json'] }],
      })
      if (result.canceled || !result.filePath) return { canceled: true }
      await fsp.writeFile(result.filePath, String(payload.content || ''), 'utf8')
      return { canceled: false, filePath: result.filePath }
    } catch (error) {
      return { canceled: false, error: (error && error.message) || '导出失败' }
    }
  })

  ipcMain.handle('dialog:importJson', async () => {
    try {
      const result = await dialog.showOpenDialog({
        title: '导入数据备份',
        properties: ['openFile'],
        filters: [{ name: 'JSON 数据备份', extensions: ['json'] }],
      })
      if (result.canceled || result.filePaths.length === 0) return { canceled: true }
      const filePath = result.filePaths[0]
      const content = (await fsp.readFile(filePath, 'utf8')).replace(/^\uFEFF/, '')
      return { canceled: false, filePath, content }
    } catch (error) {
      return { canceled: false, error: (error && error.message) || '读取文件失败' }
    }
  })

  ipcMain.handle('dialog:chooseFolder', async (_event, initialDir) => {
    try {
      const options = {
        title: '选择同步文件夹',
        properties: ['openDirectory', 'createDirectory'],
      }
      if (typeof initialDir === 'string' && initialDir.trim()) options.defaultPath = initialDir.trim()
      const result = await dialog.showOpenDialog(options)
      if (result.canceled || result.filePaths.length === 0) return { canceled: true }
      return { canceled: false, path: result.filePaths[0] }
    } catch (error) {
      return { canceled: false, error: (error && error.message) || '选择文件夹失败' }
    }
  })

  ipcMain.handle('sync:test', async (_event, config) => sync.testConnection(config))
  ipcMain.handle('sync:push', async (_event, config, envelope) => sync.push(config, envelope))
  ipcMain.handle('sync:pull', async (_event, config) => sync.pull(config))
  ipcMain.handle('sync:smart', async (_event, config, localEnvelope) => sync.smart(config, localEnvelope))

  ipcMain.handle('window:setTitleBarTheme', async (_event, theme) => {
    const win = BrowserWindow.getAllWindows()[0]
    if (process.platform !== 'darwin' && win && typeof win.setTitleBarOverlay === 'function') {
      try {
        if (theme === 'dark') {
          win.setTitleBarOverlay({ color: '#171D1C', symbolColor: '#BEC9C5', height: 40 })
        } else {
          win.setTitleBarOverlay({ color: '#EFF5F2', symbolColor: '#3F4946', height: 40 })
        }
      } catch {
        // 部分平台不支持标题栏覆盖层，忽略即可
      }
    }
    return { ok: true }
  })

  ipcMain.handle('app:version', async () => app.getVersion())
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    registerIpc()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
