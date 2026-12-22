import { reactive } from 'vue'
import {
  applyHolidayYearPayload,
  getCoveredHolidayYears,
  pruneHolidayYears,
  type HolidayDayItem,
} from '@/core/holidays'
import { loadCalendarData, saveCalendarData } from '@/services/bridge'

interface HolidaySource {
  id: string
  label: string
  urls: (year: number) => string[]
  parse: (raw: unknown, year: number) => HolidayDayItem[] | null
}

const datePattern = /^\d{4}-\d{2}-\d{2}$/

function inYear(date: string, year: number): boolean {
  return datePattern.test(date) && date.startsWith(`${year}-`)
}

/** 数据完整性校验：防止源结构变更或异常内容污染工作日判定 */
function validDays(days: HolidayDayItem[], year: number): boolean {
  if (days.length < 10 || days.length > 45) return false
  const names = new Set<string>()
  for (const day of days) {
    if (!day.name || !inYear(day.date, year)) return false
    names.add(day.name)
  }
  return days.filter((day) => day.isOffDay).length >= 10 && names.size >= 4
}

/** 源 1：holiday-cn 数据集，字段 {year, days:[{name,date,isOffDay}]} */
export function parseHolidayCn(raw: unknown, year: number): HolidayDayItem[] | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Record<string, unknown>
  if (Number(data.year) !== year || !Array.isArray(data.days)) return null
  const days: HolidayDayItem[] = []
  for (const item of data.days) {
    if (!item || typeof item !== 'object') return null
    const entry = item as Record<string, unknown>
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    const date = typeof entry.date === 'string' ? entry.date.trim() : ''
    if (!name || typeof entry.isOffDay !== 'boolean') return null
    days.push({ name, date, isOffDay: entry.isOffDay })
  }
  return validDays(days, year) ? days : null
}

/** timor 接口把春节各天写作“除夕”“初一”等，统一归到“春节” */
function normalizeTimorName(name: string): string {
  if (name === '除夕' || /^初[一二三四五六七八九十]$/.test(name)) return '春节'
  return name
}

/** 源 2：timor.tech 接口，字段 {holiday:{"MM-DD":{holiday,name,target,date}}} */
export function parseTimor(raw: unknown, year: number): HolidayDayItem[] | null {
  if (!raw || typeof raw !== 'object') return null
  const map = (raw as Record<string, unknown>).holiday
  if (!map || typeof map !== 'object') return null
  const days: HolidayDayItem[] = []
  for (const [monthDay, value] of Object.entries(map as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') return null
    const entry = value as Record<string, unknown>
    const date = typeof entry.date === 'string' && entry.date ? entry.date : `${year}-${monthDay}`
    if (typeof entry.holiday !== 'boolean') return null
    const rawName = typeof entry.name === 'string' ? entry.name.trim() : ''
    const target = typeof entry.target === 'string' ? entry.target.trim() : ''
    const name = entry.holiday
      ? normalizeTimorName(rawName)
      : target || rawName.replace(/(前|后)?补班$/, '')
    if (!name) return null
    days.push({ name, date, isOffDay: entry.holiday })
  }
  return validDays(days, year) ? days : null
}

/** 源 3：chinese-days 数据集，字段 {holidays, workdays}，值为 "English,中文,天数" */
export function parseChineseDays(raw: unknown, year: number): HolidayDayItem[] | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Record<string, unknown>
  const holidays = data.holidays
  const workdays = data.workdays
  if (!holidays || typeof holidays !== 'object') return null
  const pickName = (value: unknown): string => {
    if (typeof value !== 'string') return ''
    const parts = value.split(',')
    return (parts[1] ?? parts[0] ?? '').trim()
  }
  const days: HolidayDayItem[] = []
  for (const [date, value] of Object.entries(holidays as Record<string, unknown>)) {
    const name = pickName(value)
    if (!name) return null
    days.push({ name, date, isOffDay: true })
  }
  if (workdays && typeof workdays === 'object') {
    for (const [date, value] of Object.entries(workdays as Record<string, unknown>)) {
      const name = pickName(value)
      if (!name) return null
      days.push({ name, date, isOffDay: false })
    }
  }
  return validDays(days, year) ? days : null
}

const SOURCES: HolidaySource[] = [
  {
    id: 'holiday-cn',
    label: 'holiday-cn 开源数据集',
    urls: (year) =>
      [
        'https://fastly.jsdelivr.net/gh/NateScarlet/holiday-cn@master/{year}.json',
        'https://gcore.jsdelivr.net/gh/NateScarlet/holiday-cn@master/{year}.json',
        'https://testingcf.jsdelivr.net/gh/NateScarlet/holiday-cn@master/{year}.json',
        'https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/{year}.json',
      ].map((url) => url.replace('{year}', String(year))),
    parse: parseHolidayCn,
  },
  {
    id: 'timor.tech',
    label: 'timor.tech 节假日接口',
    urls: (year) => [`https://timor.tech/api/holiday/year/${year}`],
    parse: parseTimor,
  },
  {
    id: 'chinese-days',
    label: 'chinese-days 开源数据集',
    urls: (year) =>
      [
        'https://fastly.jsdelivr.net/npm/chinese-days/dist/years/{year}.json',
        'https://gcore.jsdelivr.net/npm/chinese-days/dist/years/{year}.json',
      ].map((url) => url.replace('{year}', String(year))),
    parse: parseChineseDays,
  },
]

const REQUEST_TIMEOUT = 8000
/** 每年 11 月起，国务院办公厅通常已发布下一年安排 */
const NEXT_YEAR_SYNC_MONTH = 11

interface CachedHolidayYear {
  year: number
  days: HolidayDayItem[]
  sourceId: string
  fetchedAt: string
}

interface CachedSourceStatus {
  status: 'ok' | 'failed'
  detail: string
  checkedAt: string
}

interface HolidayCache {
  years: Record<string, CachedHolidayYear>
  sources: Record<string, CachedSourceStatus>
  lastRunAt: string | null
  lastSuccessAt: string | null
}

export interface HolidaySyncSummary {
  updated: number[]
  added: number[]
  failed: number[]
  source: string
}

export type HolidaySourceState = 'ok' | 'failed' | 'unverified'

export interface HolidaySourceStatus {
  id: string
  label: string
  status: HolidaySourceState
  detail: string
  checkedAt: string | null
}

function defaultSourceStatuses(): HolidaySourceStatus[] {
  return SOURCES.map((source) => ({
    id: source.id,
    label: source.label,
    status: 'unverified',
    detail: '',
    checkedAt: null,
  }))
}

/** 供界面展示的自动同步状态 */
export const holidaySyncState = reactive({
  running: false,
  lastRunAt: null as string | null,
  lastSuccessAt: null as string | null,
  coveredYears: [] as number[],
  sources: defaultSourceStatuses(),
})

function applySourceStatuses(map: Record<string, CachedSourceStatus> | undefined): void {
  holidaySyncState.sources = SOURCES.map((source) => {
    const item = map?.[source.id]
    return {
      id: source.id,
      label: source.label,
      status: item ? item.status : 'unverified',
      detail: item?.detail ?? '',
      checkedAt: item?.checkedAt ?? null,
    }
  })
}

function emptyCache(): HolidayCache {
  return { years: {}, sources: {}, lastRunAt: null, lastSuccessAt: null }
}

async function readCache(): Promise<HolidayCache> {
  let raw: unknown
  try {
    raw = await loadCalendarData()
  } catch {
    return emptyCache()
  }
  if (!raw || typeof raw !== 'object') return emptyCache()
  const parsed = raw as Record<string, unknown>
  const cache = emptyCache()
  const yearsRaw = parsed.years && typeof parsed.years === 'object' ? (parsed.years as Record<string, unknown>) : {}
  for (const [key, value] of Object.entries(yearsRaw)) {
    const year = Number(key)
    if (!Number.isInteger(year) || !value || typeof value !== 'object') continue
    const entry = value as Record<string, unknown>
    if (!Array.isArray(entry.days) || !validDays(entry.days as HolidayDayItem[], year)) continue
    cache.years[key] = {
      year,
      days: entry.days as HolidayDayItem[],
      sourceId: typeof entry.sourceId === 'string' ? entry.sourceId : '',
      fetchedAt: typeof entry.fetchedAt === 'string' ? entry.fetchedAt : new Date(0).toISOString(),
    }
  }
  const sourcesRaw = parsed.sources && typeof parsed.sources === 'object' ? (parsed.sources as Record<string, unknown>) : {}
  for (const [id, value] of Object.entries(sourcesRaw)) {
    if (!value || typeof value !== 'object') continue
    const item = value as Record<string, unknown>
    if (item.status !== 'ok' && item.status !== 'failed') continue
    cache.sources[id] = {
      status: item.status,
      detail: typeof item.detail === 'string' ? item.detail : '',
      checkedAt: typeof item.checkedAt === 'string' ? item.checkedAt : new Date(0).toISOString(),
    }
  }
  cache.lastRunAt = typeof parsed.lastRunAt === 'string' ? parsed.lastRunAt : null
  cache.lastSuccessAt = typeof parsed.lastSuccessAt === 'string' ? parsed.lastSuccessAt : null
  return cache
}

async function writeCache(cache: HolidayCache): Promise<void> {
  try {
    await saveCalendarData({
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      years: cache.years,
      sources: cache.sources,
      lastRunAt: cache.lastRunAt,
      lastSuccessAt: cache.lastSuccessAt,
    })
  } catch {
    // 缓存写入失败不影响本次计算结果
  }
}

function sourceLabel(sourceId: string): string {
  return SOURCES.find((source) => source.id === sourceId)?.label ?? sourceId
}

function cacheStamp(): string {
  const now = new Date()
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
}

async function requestJson(url: string): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT)
  try {
    const separator = url.includes('?') ? '&' : '?'
    const response = await fetch(`${url}${separator}t=${cacheStamp()}`, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

interface SourceProbeResult {
  days: HolidayDayItem[] | null
  status: 'ok' | 'failed'
  detail: string
}

/** 探测单个数据源：任一路径请求成功且解析通过即视为连通 */
async function probeSource(source: HolidaySource, year: number): Promise<SourceProbeResult> {
  let reachable = false
  for (const url of source.urls(year)) {
    const raw = await requestJson(url)
    if (!raw) continue
    reachable = true
    const days = source.parse(raw, year)
    if (days) return { days, status: 'ok', detail: '连接正常，数据校验通过' }
  }
  return {
    days: null,
    status: 'failed',
    detail: reachable ? '已连通但返回数据校验失败' : '无法连接或请求超时',
  }
}

interface YearFetchResult {
  found: { days: HolidayDayItem[]; sourceId: string } | null
  statuses: Record<string, CachedSourceStatus>
}

/** 并行探测全部数据源记录联通状态，按优先级采用首个可用源的数据 */
async function fetchYear(year: number, checkedAt: string): Promise<YearFetchResult> {
  const results = await Promise.all(
    SOURCES.map(async (source) => ({ source, result: await probeSource(source, year) })),
  )
  const statuses: Record<string, CachedSourceStatus> = {}
  let found: { days: HolidayDayItem[]; sourceId: string } | null = null
  for (const { source, result } of results) {
    statuses[source.id] = { status: result.status, detail: result.detail, checkedAt }
    if (!found && result.status === 'ok' && result.days) {
      found = { days: result.days, sourceId: source.id }
    }
  }
  return { found, statuses }
}

/** 滚动窗口：上一年、本年、下一年；随系统时间自动后移，不写死具体年份 */
export function getHolidayWindowYears(base: Date = new Date()): number[] {
  const thisYear = base.getFullYear()
  return [thisYear - 1, thisYear, thisYear + 1]
}

/** 只保留上一年、本年、下一年，超期数据在使用前清理 */
function holidayWindow(): number[] {
  return getHolidayWindowYears()
}

function pruneCache(cache: HolidayCache): boolean {
  const keep = new Set(holidayWindow())
  let pruned = false
  for (const key of Object.keys(cache.years)) {
    if (!keep.has(Number(key))) {
      delete cache.years[key]
      pruned = true
    }
  }
  return pruned
}

/** 读取本地缓存并写入内存，保证离线启动时仍使用最近一次同步的数据 */
export async function loadHolidayCache(): Promise<void> {
  const cache = await readCache()
  if (pruneCache(cache)) await writeCache(cache)
  pruneHolidayYears(holidayWindow())
  let latest: string | null = cache.lastSuccessAt
  for (const entry of Object.values(cache.years)) {
    applyHolidayYearPayload({
      year: entry.year,
      days: entry.days,
      source: sourceLabel(entry.sourceId),
      fetchedAt: entry.fetchedAt,
    })
    if (!latest || entry.fetchedAt > latest) latest = entry.fetchedAt
  }
  holidaySyncState.lastSuccessAt = latest
  holidaySyncState.lastRunAt = cache.lastRunAt
  holidaySyncState.coveredYears = getCoveredHolidayYears()
  applySourceStatuses(cache.sources)
}

/** 执行同步：逐年前推，任一源可用即采用，并记录各源连通状态 */
async function runSync(years: number[]): Promise<HolidaySyncSummary> {
  const summary: HolidaySyncSummary = { updated: [], added: [], failed: [], source: '' }
  const runAt = new Date().toISOString()
  const cache = await readCache()
  holidaySyncState.running = true
  holidaySyncState.lastRunAt = runAt
  try {
    cache.lastRunAt = runAt
    for (const year of years) {
      const { found, statuses } = await fetchYear(year, runAt)
      cache.sources = { ...cache.sources, ...statuses }
      applySourceStatuses(cache.sources)
      if (!found) {
        summary.failed.push(year)
        await writeCache(cache)
        continue
      }
      const wasCovered = Boolean(cache.years[year])
      const entry: CachedHolidayYear = {
        year,
        days: found.days,
        sourceId: found.sourceId,
        fetchedAt: new Date().toISOString(),
      }
      cache.years[year] = entry
      cache.lastSuccessAt = entry.fetchedAt
      applyHolidayYearPayload({
        year,
        days: entry.days,
        source: sourceLabel(entry.sourceId),
        fetchedAt: entry.fetchedAt,
      })
      holidaySyncState.lastSuccessAt = entry.fetchedAt
      holidaySyncState.coveredYears = getCoveredHolidayYears()
      summary.updated.push(year)
      if (!wasCovered) summary.added.push(year)
      summary.source = entry.sourceId
      await writeCache(cache)
    }
    // 写入后按窗口清理，跨年时自动丢弃超期年份
    if (pruneCache(cache)) await writeCache(cache)
    pruneHolidayYears(holidayWindow())
    holidaySyncState.coveredYears = getCoveredHolidayYears()
    return summary
  } finally {
    holidaySyncState.running = false
  }
}

/**
 * 启动时的自动同步：
 * - 覆盖上一年与当年（首次安装或跨年时补齐，便于查看历史月份的实际情况）；
 * - 每年 11 月起的启动额外检查下一年安排，缺失则同步一次；
 * - 已同步的年份永久跳过，成功后后续启动不再发起同步；
 * - 窗口随系统时间滚动，仅保留上一年、本年、下一年。
 */
export async function autoSyncHolidays(): Promise<HolidaySyncSummary> {
  const now = new Date()
  const thisYear = now.getFullYear()
  const targetYears = [thisYear - 1, thisYear]
  if (now.getMonth() + 1 >= NEXT_YEAR_SYNC_MONTH) targetYears.push(thisYear + 1)
  const covered = new Set(getCoveredHolidayYears())
  const missing = targetYears.filter((year) => !covered.has(year))
  if (missing.length === 0) {
    const cache = await readCache()
    applySourceStatuses(cache.sources)
    return { updated: [], added: [], failed: [], source: '' }
  }
  return runSync(missing)
}

/** 手动同步：无视已同步状态，强制刷新当前窗口内的全部年份 */
export async function manualSyncHolidays(): Promise<HolidaySyncSummary> {
  return runSync(getHolidayWindowYears())
}
