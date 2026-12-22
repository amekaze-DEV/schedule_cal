/**
 * 开发用冒烟测试：以隔离的临时数据目录启动 Electron，
 * 验证页面加载、XLSX 导出 IPC、同步 IPC 与 APPDATA 数据落盘。
 * 用法：npm run smoke
 */
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const root = path.join(__dirname, '..')
const electronPath = require('electron')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'schedulecalc-smoke-'))
const resultFile = path.join(tmp, 'result.json')

const env = {
  ...process.env,
  SCHEDULECAL_SMOKE: '1',
  SCHEDULECAL_USER_DATA: path.join(tmp, 'user-data'),
  SCHEDULECAL_SMOKE_EXPORT_XLSX: path.join(tmp, 'export.xlsx'),
  SCHEDULECAL_SMOKE_SYNC_DIR: path.join(tmp, 'sync-dir'),
  SCHEDULECAL_SMOKE_RESULT: resultFile,
}

const child = spawn(electronPath, ['.'], { cwd: root, env, stdio: 'inherit' })

child.on('exit', (code) => {
  let result = null
  try {
    result = JSON.parse(fs.readFileSync(resultFile, 'utf8'))
  } catch {
    // 忽略读取失败，按失败退出
  }
  if (!result) {
    console.error('冒烟测试失败：未生成结果文件')
    process.exit(1)
  }
  console.log('冒烟测试结果：', result.ok ? '通过' : '失败')
  console.log('步骤：', result.steps.join(', '))
  if (result.error) console.error('错误：', result.error)
  process.exit(result.ok ? 0 : 1)
})
