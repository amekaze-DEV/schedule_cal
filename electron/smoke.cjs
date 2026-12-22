const fsp = require('node:fs/promises')
const path = require('node:path')

async function runSmoke(win, app) {
  const result = { ok: false, steps: [] }
  try {
    await new Promise((resolve) => setTimeout(resolve, 2800))
    const dom = await win.webContents.executeJavaScript(`(async () => {
      const api = window.scheduleApi;
      const text = document.body.innerText || '';
      const buttons = Array.from(document.querySelectorAll('button')).map((b) => (b.innerText || b.getAttribute('aria-label') || '').trim()).filter(Boolean);
      const dataPath = api ? await api.getDataPath() : null;
      const version = api ? await api.getVersion() : null;
      return {
        title: document.title,
        hasApi: !!api,
        platformAttr: document.documentElement.dataset.platform || '',
        bodyLength: text.length,
        textSample: text.slice(0, 1200),
        buttons: buttons.slice(0, 40),
        dataPath,
        version,
        appClass: document.querySelector('.v-application') ? 'vuetify-ready' : 'no-vuetify'
      };
    })()`)
    result.dom = dom
    result.steps.push('dom-loaded')

    if (process.env.SCHEDULECAL_SMOKE_SCREENSHOT) {
      const image = await win.webContents.capturePage()
      await fsp.writeFile(process.env.SCHEDULECAL_SMOKE_SCREENSHOT, image.toPNG())
      result.steps.push('screenshot-captured')
    }

    const dataDir = process.env.SCHEDULECAL_USER_DATA
    if (dataDir) {
      try {
        await fsp.access(path.join(dataDir, 'data.json'))
        result.steps.push('data-json-exists')
      } catch {
        result.steps.push('data-json-missing')
      }
    }

    if (process.env.SCHEDULECAL_SMOKE_EXPORT_XLSX) {
      const clicked = await win.webContents.executeJavaScript(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.innerText || '').includes('导出 XLSX'));
        if (!btn) return false;
        btn.click();
        return true;
      })()`)
      result.steps.push(clicked ? 'xlsx-export-clicked' : 'xlsx-export-button-missing')
      await new Promise((resolve) => setTimeout(resolve, 4500))
      try {
        const stat = await fsp.stat(process.env.SCHEDULECAL_SMOKE_EXPORT_XLSX)
        result.xlsxExportBytes = stat.size
        result.steps.push(stat.size > 5000 ? 'xlsx-exported' : 'xlsx-too-small')
      } catch {
        result.steps.push('xlsx-export-missing')
      }
    }

    if (process.env.SCHEDULECAL_SMOKE_SYNC_DIR) {
      const config = {
        provider: 'folder',
        webdav: { url: '', username: '', password: '', remoteDir: 'ScheduleCalc' },
        smb: { path: '' },
        folder: { path: process.env.SCHEDULECAL_SMOKE_SYNC_DIR },
        account: 'smoke-account',
        syncCode: 'smoke-code',
      }
      const syncResult = await win.webContents.executeJavaScript(`(async () => {
        const api = window.scheduleApi;
        const config = ${JSON.stringify(config)};
        const test = await api.syncTest(config);
        const envelope = {
          format: 'schedulecalc-sync', version: 1, account: 'smoke-account', syncCode: 'smoke-code',
          updatedAt: new Date().toISOString(), appVersion: '1.0.0',
          data: { devices: [], grades: [], transitions: [], negativeList: [], schedules: {}, settings: {}, sync: {} }
        };
        const push = await api.syncPush(config, envelope);
        const pull = await api.syncPull(config);
        return { test, push, pullOk: !!(pull && pull.ok), pullAccount: pull && pull.envelope && pull.envelope.account };
      })()`)
      result.sync = {
        testOk: !!syncResult.test?.ok,
        pushOk: !!syncResult.push?.ok,
        pullOk: !!syncResult.pullOk,
        pullAccount: syncResult.pullAccount || null,
      }
      if (result.sync.testOk) result.steps.push('sync-test-ok')
      if (result.sync.pushOk) result.steps.push('sync-push-ok')
      if (result.sync.pullOk) result.steps.push('sync-pull-ok')
    }

    result.ok =
      !!dom.hasApi &&
      dom.appClass === 'vuetify-ready' &&
      dom.bodyLength > 100 &&
      !result.steps.includes('xlsx-export-missing') &&
      !result.steps.includes('xlsx-export-button-missing') &&
      !result.steps.includes('xlsx-too-small') &&
      (!result.sync || (result.sync.testOk && result.sync.pushOk && result.sync.pullOk))
  } catch (error) {
    result.error = (error && error.stack) || String(error)
  } finally {
    if (process.env.SCHEDULECAL_SMOKE_RESULT) {
      await fsp.writeFile(process.env.SCHEDULECAL_SMOKE_RESULT, JSON.stringify(result, null, 2), 'utf8').catch(() => {})
    }
    console.log('SMOKE_RESULT', JSON.stringify(result))
    app.quit()
  }
}

module.exports = { runSmoke }
