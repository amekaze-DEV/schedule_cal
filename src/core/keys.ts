import { pad2 } from './datetime'

export function scheduleKey(deviceId: string, year: number, month: number): string {
  return `${deviceId}::${year}-${pad2(month)}`
}

export function newId(prefix: string): string {
  const globalCrypto = globalThis.crypto
  if (globalCrypto && typeof globalCrypto.randomUUID === 'function') {
    return `${prefix}-${globalCrypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function normalizeText(value: string): string {
  return value.trim().toLocaleLowerCase('zh-CN')
}
