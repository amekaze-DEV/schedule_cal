const fs = require('node:fs/promises')
const path = require('node:path')
const { execFile } = require('node:child_process')

const SYNC_FORMAT = 'schedulecalc-sync'
const REQUEST_TIMEOUT = 20000

function safeAccount(account) {
  return String(account || '').trim().replace(/[\\/:*?"<>|\s]+/g, '_') || 'default'
}

function remoteFileName(account) {
  return `ScheduleCalc_${safeAccount(account)}.json`
}

function cleanBaseUrl(url) {
  const text = String(url || '').trim()
  if (!/^https?:\/\//i.test(text)) {
    throw new Error('WebDAV 地址需以 http:// 或 https:// 开头')
  }
  return text.endsWith('/') ? text : `${text}/`
}

function encodeSegments(dir) {
  return String(dir || '')
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
}

function webdavAuthHeader(webdav) {
  const username = String(webdav.username || '')
  const password = String(webdav.password || '')
  if (!username && !password) return {}
  return { Authorization: `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}` }
}

async function webdavRequest(webdav, url, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeout || REQUEST_TIMEOUT)
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': 'ScheduleCalc/1.0',
        ...webdavAuthHeader(webdav),
        ...(options.headers || {}),
      },
    })
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new Error('WebDAV 请求超时，请检查网络或服务地址')
    }
    const cause = error && error.cause ? error.cause : error
    const code = cause && cause.code ? cause.code : ''
    if (code === 'ENOTFOUND') throw new Error('无法解析 WebDAV 服务器地址，请检查域名')
    if (code === 'ECONNREFUSED') throw new Error('WebDAV 服务器拒绝连接，请检查地址与端口')
    if (code === 'CERT_HAS_EXPIRED' || code === 'DEPTH_ZERO_SELF_SIGNED_CERT' || code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE') {
      throw new Error('WebDAV 服务器证书校验失败，请使用有效 HTTPS 证书或改用其他同步方式')
    }
    throw new Error(`WebDAV 连接失败：${(cause && cause.message) || (error && error.message) || '未知网络错误'}`)
  } finally {
    clearTimeout(timer)
  }
}

function webdavStatusError(status, action, bodyText) {
  const snippet = bodyText ? `：${bodyText.slice(0, 120).replace(/\s+/g, ' ')}` : ''
  if (status === 401) return new Error(`WebDAV 认证失败（401），请检查用户名与应用密码${snippet}`)
  if (status === 403) return new Error(`WebDAV 无权限访问（403），请检查账号权限与远程目录${snippet}`)
  if (status === 404) return new Error(`WebDAV 路径不存在（404），请检查服务地址与远程目录${snippet}`)
  if (status === 409) return new Error(`WebDAV 目录不存在（409），无法${action}${snippet}`)
  if (status === 507) return new Error(`WebDAV 存储空间不足（507），无法${action}`)
  return new Error(`WebDAV ${action}失败（HTTP ${status}）${snippet}`)
}

function webdavFileUrl(webdav, account) {
  const baseUrl = cleanBaseUrl(webdav.url)
  const dirs = encodeSegments(webdav.remoteDir || 'ScheduleCalc')
  const prefix = dirs.length > 0 ? `${dirs.join('/')}/` : ''
  return {
    baseUrl,
    dirUrl: `${baseUrl}${prefix}`,
    fileUrl: `${baseUrl}${prefix}${encodeURIComponent(remoteFileName(account))}`,
  }
}

async function webdavEnsureDirs(webdav) {
  const baseUrl = cleanBaseUrl(webdav.url)
  const dirs = encodeSegments(webdav.remoteDir || 'ScheduleCalc')
  let current = baseUrl
  for (const dir of dirs) {
    current += `${dir}/`
    const response = await webdavRequest(webdav, current, { method: 'MKCOL' })
    if (response.status === 401 || response.status === 403) {
      throw webdavStatusError(response.status, '创建远程目录', await response.text())
    }
    // 201 创建成功；405 已存在；部分服务返回 301/302/409 也继续尝试 PUT，由 PUT 给出准确错误
  }
}

async function webdavTest(webdav) {
  if (!String(webdav.url || '').trim()) throw new Error('请填写 WebDAV 服务地址')
  const baseUrl = cleanBaseUrl(webdav.url)
  const response = await webdavRequest(webdav, baseUrl, {
    method: 'PROPFIND',
    headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
    body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/></d:prop></d:propfind>',
  })
  if (response.status === 401 || response.status === 403) {
    throw webdavStatusError(response.status, '连接测试', await response.text())
  }
  if (response.status === 404) {
    throw new Error('WebDAV 服务地址不存在（404），请检查地址是否正确')
  }
  if (![200, 207, 301, 302, 405].includes(response.status)) {
    throw webdavStatusError(response.status, '连接测试', await response.text())
  }
  return 'WebDAV 连接成功'
}

async function webdavRead(webdav, account) {
  const { fileUrl } = webdavFileUrl(webdav, account)
  const response = await webdavRequest(webdav, fileUrl, { method: 'GET' })
  if (response.status === 404) return null
  if (!response.ok) throw webdavStatusError(response.status, '读取云端数据', await response.text())
  return await response.text()
}

async function webdavWrite(webdav, account, content) {
  await webdavEnsureDirs(webdav)
  const { fileUrl } = webdavFileUrl(webdav, account)
  const response = await webdavRequest(webdav, fileUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: content,
  })
  if (!response.ok) throw webdavStatusError(response.status, '上传云端数据', await response.text())
}

function normalizeSmbPath(raw) {
  let text = String(raw || '').trim()
  if (!text) throw new Error('请填写 SMB 共享路径')
  if (/^smb:\/\//i.test(text)) {
    const withoutScheme = text.replace(/^smb:\/\//i, '')
    const parts = withoutScheme.split('/').filter(Boolean)
    if (parts.length < 2) throw new Error('SMB 路径格式应为 smb://服务器/共享名/目录')
    const host = parts.shift()
    const share = parts.shift()
    const rest = parts.join('\\')
    text = `\\\\${host}\\${share}${rest ? `\\${rest}` : ''}`
  }
  if (!text.startsWith('\\\\')) {
    throw new Error('SMB 路径应为 UNC 格式，例如 \\\\192.168.1.10\\share\\ScheduleCalc')
  }
  return text.replace(/\//g, '\\').replace(/\\+$/, '')
}

function runNet(args) {
  return new Promise((resolve) => {
    execFile('net.exe', args, { windowsHide: true, timeout: 15000 }, (error, stdout, stderr) => {
      const text = `${stdout || ''}${stderr || ''}`.trim()
      resolve({ ok: !error, text })
    })
  })
}

/** 使用 net use 以指定账号建立 SMB 会话，后续 fs 访问该共享时复用该会话 */
async function connectSmb(smb) {
  if (process.platform !== 'win32') throw new Error('SMB 共享同步仅支持 Windows 客户端')
  const username = String((smb && smb.username) || '').trim()
  const password = String((smb && smb.password) || '')
  if (!username) return
  const dir = normalizeSmbPath(smb && smb.path)
  const parts = dir.replace(/^\\\\/, '').split('\\').filter(Boolean)
  if (parts.length < 2) throw new Error('SMB 路径应包含服务器与共享名，例如 \\\\192.168.1.10\\share\\ScheduleCalc')
  const root = `\\\\${parts[0]}\\${parts[1]}`
  await runNet(['use', root, '/delete', '/y'])
  const result = await runNet(['use', root, password, `/user:${username}`, '/persistent:no'])
  if (!result.ok) {
    const detail = result.text.replace(/\s+/g, ' ').slice(0, 200)
    throw new Error(`SMB 登录失败：${detail || '请检查用户名与密码'}`)
  }
}

async function ensureWritableDir(dir, label) {
  if (!dir) throw new Error(`请填写${label}`)
  try {
    const stat = await fs.stat(dir)
    if (!stat.isDirectory()) throw new Error(`${label}不是文件夹：${dir}`)
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      await fs.mkdir(dir, { recursive: true })
    } else {
      throw error
    }
  }
  const probe = path.join(dir, `.schedulecalc_probe_${process.pid}_${Date.now()}`)
  await fs.writeFile(probe, 'ok', 'utf8')
  await fs.unlink(probe).catch(() => {})
}

function friendlyFsError(error, label) {
  if (error && error.message && /[\u4e00-\u9fff]/.test(error.message)) return error
  const code = error && error.code ? error.code : ''
  if (code === 'ENOENT') return new Error(`${label}不存在或无法访问，请检查路径与网络`)
  if (code === 'EACCES' || code === 'EPERM') return new Error(`${label}无写入权限，请检查共享权限或当前 Windows 账号`)
  if (code === 'EBUSY') return new Error(`${label}正被占用，请稍后重试`)
  if (code === 'ENOTFOUND' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return new Error(`无法连接${label}，请检查网络与共享地址`)
  return new Error(`${label}访问失败：${(error && error.message) || '未知错误'}`)
}

async function fsTest(dir, label) {
  try {
    await ensureWritableDir(dir, label)
    return `${label}可正常读写`
  } catch (error) {
    throw friendlyFsError(error, label)
  }
}

async function fsReadFile(dir, account, label) {
  const target = path.join(dir, remoteFileName(account))
  try {
    return await fs.readFile(target, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    throw friendlyFsError(error, label)
  }
}

async function fsWriteFile(dir, account, content, label) {
  try {
    await ensureWritableDir(dir, label)
    const target = path.join(dir, remoteFileName(account))
    const temp = `${target}.tmp-${process.pid}-${Date.now()}`
    await fs.writeFile(temp, content, 'utf8')
    await fs.rename(temp, target)
  } catch (error) {
    throw friendlyFsError(error, label)
  }
}

function adapterFor(config) {
  const provider = config && config.provider
  if (provider === 'webdav') {
    return {
      label: 'WebDAV',
      test: () => webdavTest(config.webdav || {}),
      read: (account) => webdavRead(config.webdav || {}, account),
      write: (account, content) => webdavWrite(config.webdav || {}, account, content),
    }
  }
  if (provider === 'smb') {
    const smb = config.smb || {}
    const getDir = () => normalizeSmbPath(smb.path)
    return {
      label: 'SMB 共享',
      test: async () => {
        await connectSmb(smb)
        return fsTest(getDir(), 'SMB 共享')
      },
      read: async (account) => {
        await connectSmb(smb)
        return fsReadFile(getDir(), account, 'SMB 共享')
      },
      write: async (account, content) => {
        await connectSmb(smb)
        return fsWriteFile(getDir(), account, content, 'SMB 共享')
      },
    }
  }
  if (provider === 'folder') {
    const getDir = () => {
      const value = String((config.folder && config.folder.path) || '').trim()
      if (!value) throw new Error('请填写本地同步目录')
      return value
    }
    return {
      label: '同步至本地文件夹',
      test: async () => fsTest(getDir(), '同步至本地文件夹'),
      read: async (account) => fsReadFile(getDir(), account, '同步至本地文件夹'),
      write: async (account, content) => fsWriteFile(getDir(), account, content, '同步至本地文件夹'),
    }
  }
  return {
    label: '同步服务',
    test: async () => {
      throw new Error('请选择同步方式')
    },
    read: async () => {
      throw new Error('请选择同步方式')
    },
    write: async () => {
      throw new Error('请选择同步方式')
    },
  }
}

function validateSyncIdentity(config) {
  const account = String((config && config.account) || '').trim()
  const syncCode = String((config && config.syncCode) || '')
  if (!account) throw new Error('请先设置 APP 账号')
  if (!syncCode) throw new Error('请先设置同步识别码')
  return { account, syncCode }
}

function parseEnvelope(text) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('云端文件不是有效的 JSON，可能已损坏')
  }
  if (!parsed || parsed.format !== SYNC_FORMAT) {
    throw new Error('云端文件不是排产计算器同步数据')
  }
  if (!parsed.account || typeof parsed.syncCode !== 'string') {
    throw new Error('云端同步数据缺少账号标识')
  }
  return parsed
}

function assertIdentity(envelope, account, syncCode) {
  if (envelope.account !== account) {
    throw new Error(`APP 账号不匹配：云端数据属于账号「${envelope.account}」，当前账号为「${account}」`)
  }
  if (envelope.syncCode !== syncCode) {
    throw new Error('同步识别码不匹配，请核对 APP 账号与同步识别码')
  }
}

async function testConnection(config) {
  try {
    const adapter = adapterFor(config)
    const message = await adapter.test()
    return { ok: true, message: `${adapter.label}：${message}` }
  } catch (error) {
    return { ok: false, error: (error && error.message) || '连接测试失败' }
  }
}

async function push(config, envelope) {
  try {
    const { account, syncCode } = validateSyncIdentity(config)
    if (!envelope || envelope.format !== SYNC_FORMAT) throw new Error('待上传的数据格式不正确')
    if (envelope.account !== account || envelope.syncCode !== syncCode) {
      throw new Error('待上传数据的账号标识与当前设置不一致')
    }
    const adapter = adapterFor(config)
    const existingText = await adapter.read(account)
    if (existingText != null) {
      const existing = parseEnvelope(existingText)
      assertIdentity(existing, account, syncCode)
    }
    await adapter.write(account, JSON.stringify(envelope, null, 2))
    return {
      ok: true,
      fileName: remoteFileName(account),
      updatedAt: envelope.updatedAt,
      message: `已上传到${adapter.label}：${remoteFileName(account)}`,
    }
  } catch (error) {
    return { ok: false, error: (error && error.message) || '上传失败' }
  }
}

async function pull(config) {
  try {
    const { account, syncCode } = validateSyncIdentity(config)
    const adapter = adapterFor(config)
    const text = await adapter.read(account)
    if (text == null) {
      return { ok: false, code: 'NOT_FOUND', error: `云端尚未找到账号「${account}」的同步数据（${remoteFileName(account)}）` }
    }
    const envelope = parseEnvelope(text)
    assertIdentity(envelope, account, syncCode)
    return {
      ok: true,
      envelope,
      fileName: remoteFileName(account),
      message: `已从${adapter.label}读取：${remoteFileName(account)}`,
    }
  } catch (error) {
    return { ok: false, error: (error && error.message) || '读取云端数据失败' }
  }
}

function timeValue(value) {
  const ms = Date.parse(value || '')
  return Number.isFinite(ms) ? ms : 0
}

async function smart(config, localEnvelope) {
  try {
    const { account, syncCode } = validateSyncIdentity(config)
    if (!localEnvelope || localEnvelope.format !== SYNC_FORMAT) throw new Error('本机同步数据格式不正确')
    if (localEnvelope.account !== account || localEnvelope.syncCode !== syncCode) {
      throw new Error('本机同步数据的账号标识与当前设置不一致')
    }
    const adapter = adapterFor(config)
    const text = await adapter.read(account)
    if (text == null) {
      const pushed = await push(config, localEnvelope)
      if (!pushed.ok) return pushed
      return { ok: true, action: 'pushed', fileName: pushed.fileName, message: '云端暂无数据，已上传本机数据', updatedAt: localEnvelope.updatedAt }
    }
    const remoteEnvelope = parseEnvelope(text)
    assertIdentity(remoteEnvelope, account, syncCode)
    const localTime = timeValue(localEnvelope.updatedAt)
    const remoteTime = timeValue(remoteEnvelope.updatedAt || (remoteEnvelope.data && remoteEnvelope.data.meta && remoteEnvelope.data.meta.updatedAt))
    if (localTime > remoteTime) {
      const pushed = await push(config, localEnvelope)
      if (!pushed.ok) return pushed
      return { ok: true, action: 'pushed', fileName: pushed.fileName, message: '本机数据较新，已上传到云端', updatedAt: localEnvelope.updatedAt }
    }
    if (remoteTime > localTime) {
      return {
        ok: true,
        action: 'pulled',
        envelope: remoteEnvelope,
        fileName: remoteFileName(account),
        message: '云端数据较新，请确认后恢复到本机',
        updatedAt: remoteEnvelope.updatedAt,
      }
    }
    return { ok: true, action: 'none', fileName: remoteFileName(account), message: '本机与云端数据一致，无需同步', updatedAt: localEnvelope.updatedAt }
  } catch (error) {
    return { ok: false, error: (error && error.message) || '同步失败' }
  }
}

module.exports = {
  SYNC_FORMAT,
  remoteFileName,
  normalizeSmbPath,
  testConnection,
  push,
  pull,
  smart,
}
