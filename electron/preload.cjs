const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('scheduleApi', {
  isDesktop: true,
  platform: process.platform,
  loadStore: () => ipcRenderer.invoke('store:load'),
  saveStore: (store) => ipcRenderer.invoke('store:save', store),
  getDataPath: () => ipcRenderer.invoke('store:path'),
  openDataDir: () => ipcRenderer.invoke('store:openDir'),
  exportXlsx: (payload) => ipcRenderer.invoke('dialog:exportXlsx', payload),
  exportJson: (payload) => ipcRenderer.invoke('dialog:exportJson', payload),
  importJson: () => ipcRenderer.invoke('dialog:importJson'),
  chooseFolder: (initialDir) => ipcRenderer.invoke('dialog:chooseFolder', initialDir),
  loadCalendar: () => ipcRenderer.invoke('calendar:load'),
  saveCalendar: (payload) => ipcRenderer.invoke('calendar:save', payload),
  syncTest: (config) => ipcRenderer.invoke('sync:test', config),
  syncPush: (config, envelope) => ipcRenderer.invoke('sync:push', config, envelope),
  syncPull: (config) => ipcRenderer.invoke('sync:pull', config),
  syncSmart: (config, envelope) => ipcRenderer.invoke('sync:smart', config, envelope),
  setTitleBarTheme: (theme) => ipcRenderer.invoke('window:setTitleBarTheme', theme),
  getVersion: () => ipcRenderer.invoke('app:version'),
})

window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.dataset.platform = 'desktop'
})
