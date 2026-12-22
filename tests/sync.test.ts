import { createRequire } from 'node:module'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createSeedData } from '../src/core/seed'
import { createSyncEnvelope } from '../src/core/storage'

const require = createRequire(import.meta.url)
const sync = require('../electron/sync.cjs')

function baseConfig(overrides: Record<string, unknown> = {}) {
  return {
    provider: 'folder',
    webdav: { url: '', username: '', password: '', remoteDir: 'ScheduleCalc' },
    smb: { path: '' },
    folder: { path: '' },
    account: 'team-a',
    syncCode: 'code-123',
    ...overrides,
  }
}

function makeEnvelope(updatedAt: string, data = createSeedData()) {
  data.meta.updatedAt = updatedAt
  return createSyncEnvelope(data, 'team-a', 'code-123')
}

const servers: ReturnType<typeof createServer>[] = []
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
        }),
    ),
  )
})

describe('同步适配器：同步至本地文件夹', () => {
  it('测试连接、上传、读取与智能同步', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'schedulecalc-sync-'))
    const config = baseConfig({ folder: { path: dir } })

    const testResult = await sync.testConnection(config)
    expect(testResult.ok).toBe(true)
    expect(testResult.message).toContain('同步至本地文件夹')

    const envelope = makeEnvelope('2026-12-21T02:00:00.000Z')
    const pushResult = await sync.push(config, envelope)
    expect(pushResult.ok).toBe(true)
    expect(pushResult.fileName).toBe('ScheduleCalc_team-a.json')

    const pullResult = await sync.pull(config)
    expect(pullResult.ok).toBe(true)
    expect(pullResult.envelope.account).toBe('team-a')
    expect(pullResult.envelope.data.devices).toHaveLength(2)
    expect(pullResult.envelope.data.sync.syncCode).toBe('')

    const same = await sync.smart(config, envelope)
    expect(same).toMatchObject({ ok: true, action: 'none' })

    const newer = makeEnvelope('2026-12-21T03:00:00.000Z')
    const pushed = await sync.smart(config, newer)
    expect(pushed).toMatchObject({ ok: true, action: 'pushed' })

    const older = makeEnvelope('2026-12-21T01:00:00.000Z')
    const pulled = await sync.smart(config, older)
    expect(pulled).toMatchObject({ ok: true, action: 'pulled' })
    expect(pulled.envelope.updatedAt).toBe('2026-12-21T03:00:00.000Z')
  })

  it('账号或识别码不匹配时拒绝读取与覆盖', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'schedulecalc-sync-'))
    const config = baseConfig({ folder: { path: dir } })
    const envelope = makeEnvelope('2026-12-21T02:00:00.000Z')
    expect((await sync.push(config, envelope)).ok).toBe(true)

    const wrongCode = baseConfig({ folder: { path: dir }, syncCode: 'other-code' })
    const pullWrong = await sync.pull(wrongCode)
    expect(pullWrong.ok).toBe(false)
    expect(pullWrong.error).toContain('同步识别码不匹配')

    const wrongData = createSeedData()
    wrongData.meta.updatedAt = '2026-12-21T04:00:00.000Z'
    const wrongEnvelope = createSyncEnvelope(wrongData, 'team-a', 'other-code')
    const pushWrong = await sync.push(wrongCode, wrongEnvelope)
    expect(pushWrong.ok).toBe(false)
    expect(pushWrong.error).toContain('同步识别码不匹配')

    const wrongAccount = baseConfig({ folder: { path: dir }, account: 'team-b' })
    const pullOther = await sync.pull(wrongAccount)
    expect(pullOther.ok).toBe(false)
    expect(pullOther.code).toBe('NOT_FOUND')

    const raw = JSON.parse(await readFile(path.join(dir, 'ScheduleCalc_team-a.json'), 'utf8'))
    expect(raw.updatedAt).toBe('2026-12-21T02:00:00.000Z')
  })

  it('缺少账号或识别码时给出明确错误', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'schedulecalc-sync-'))
    const noAccount = baseConfig({ folder: { path: dir }, account: '' })
    expect((await sync.testConnection(noAccount)).ok).toBe(true)
    const pushResult = await sync.push(noAccount, makeEnvelope('2026-12-21T02:00:00.000Z'))
    expect(pushResult.ok).toBe(false)
    expect(pushResult.error).toContain('APP 账号')

    const noCode = baseConfig({ folder: { path: dir }, syncCode: '' })
    const pullResult = await sync.pull(noCode)
    expect(pullResult.ok).toBe(false)
    expect(pullResult.error).toContain('同步识别码')
  })

  it('云端文件损坏或格式错误时拒绝覆盖', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'schedulecalc-sync-'))
    const config = baseConfig({ folder: { path: dir } })
    await writeFile(path.join(dir, 'ScheduleCalc_team-a.json'), '{broken json', 'utf8')
    const result = await sync.push(config, makeEnvelope('2026-12-21T02:00:00.000Z'))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('JSON')
  })
})

describe('同步适配器：WebDAV', () => {
  async function startWebdavServer() {
    const files = new Map<string, string>()
    const dirs = new Set<string>(['/dav/'])
    const auth = `Basic ${Buffer.from('user:pass').toString('base64')}`
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const url = decodeURIComponent((req.url || '/').split('?')[0])
      if (req.headers.authorization !== auth) {
        res.writeHead(401)
        res.end('unauthorized')
        return
      }
      if (req.method === 'PROPFIND') {
        if (url === '/dav/') {
          res.writeHead(207, { 'Content-Type': 'application/xml' })
          res.end('<d:multistatus xmlns:d="DAV:"/>')
        } else {
          res.writeHead(404)
          res.end('not found')
        }
        return
      }
      if (req.method === 'MKCOL') {
        const parent = url.replace(/[^/]+\/$/, '')
        if (!dirs.has(parent)) {
          res.writeHead(409)
          res.end('conflict')
          return
        }
        dirs.add(url)
        res.writeHead(201)
        res.end()
        return
      }
      if (req.method === 'PUT') {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
          const parent = url.replace(/[^/]+$/, '')
          if (!dirs.has(parent)) {
            res.writeHead(409)
            res.end('conflict')
            return
          }
          files.set(url, body)
          res.writeHead(201)
          res.end()
        })
        return
      }
      if (req.method === 'GET') {
        if (!files.has(url)) {
          res.writeHead(404)
          res.end('not found')
          return
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(files.get(url))
        return
      }
      res.writeHead(405)
      res.end('method not allowed')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    servers.push(server)
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('no port')
    return { baseUrl: `http://127.0.0.1:${address.port}/dav/`, files, dirs }
  }

  it('自动创建远程目录并完成上传、读取、智能同步与校验', async () => {
    const { baseUrl, files, dirs } = await startWebdavServer()
    const config = baseConfig({
      provider: 'webdav',
      webdav: { url: baseUrl, username: 'user', password: 'pass', remoteDir: 'ScheduleCalc/TeamA' },
    })
    const testResult = await sync.testConnection(config)
    expect(testResult.ok).toBe(true)
    expect(testResult.message).toContain('WebDAV')

    const envelope = makeEnvelope('2026-12-21T02:00:00.000Z')
    const pushResult = await sync.push(config, envelope)
    expect(pushResult.ok).toBe(true)
    expect(pushResult.fileName).toBe('ScheduleCalc_team-a.json')
    expect(dirs.has('/dav/ScheduleCalc/')).toBe(true)
    expect(dirs.has('/dav/ScheduleCalc/TeamA/')).toBe(true)
    expect(files.has('/dav/ScheduleCalc/TeamA/ScheduleCalc_team-a.json')).toBe(true)

    const pullResult = await sync.pull(config)
    expect(pullResult.ok).toBe(true)
    expect(pullResult.envelope.account).toBe('team-a')

    const smartResult = await sync.smart(config, makeEnvelope('2026-12-21T01:00:00.000Z'))
    expect(smartResult).toMatchObject({ ok: true, action: 'pulled' })
  })

  it('认证失败时返回明确错误', async () => {
    const { baseUrl } = await startWebdavServer()
    const badAuth = baseConfig({
      provider: 'webdav',
      webdav: { url: baseUrl, username: 'user', password: 'wrong', remoteDir: 'ScheduleCalc' },
    })
    const result = await sync.testConnection(badAuth)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('认证失败')
  })
})

describe('SMB 路径规范化', () => {
  it('接受 UNC 与 smb:// 格式并转换', () => {
    expect(sync.normalizeSmbPath('\\\\192.168.1.10\\share\\ScheduleCalc')).toBe('\\\\192.168.1.10\\share\\ScheduleCalc')
    expect(sync.normalizeSmbPath('smb://192.168.1.10/share/ScheduleCalc')).toBe('\\\\192.168.1.10\\share\\ScheduleCalc')
    expect(() => sync.normalizeSmbPath('')).toThrow(/请填写/)
    expect(() => sync.normalizeSmbPath('C:\\local')).toThrow(/UNC/)
    expect(() => sync.normalizeSmbPath('smb://host')).toThrow(/格式/)
  })
})
