import { scheduleKey } from './keys'
import type { AppData, LocalStore, ScheduleRow } from './types'

export const SEED_DEVICE_ID = 'dev-a'
export const SEED_YEAR = 2027
export const SEED_MONTH = 1

export const GRADE_IDS = {
  gA: 'g-a',
  gB: 'g-b',
  gC: 'g-c',
  gD: 'g-d',
  gE: 'g-e',
} as const

function createSampleRows(): ScheduleRow[] {
  return [
    {
      id: 'row-1',
      endTime: '2027-01-05T15:00',
      gradeId: null,
      plannedQty: null,
      transitionQty: null,
      transitionManual: false,
      load: 31.5,
    },
    {
      id: 'row-2',
      endTime: '2027-01-08T09:00',
      gradeId: GRADE_IDS.gB,
      plannedQty: 1800,
      transitionQty: null,
      transitionManual: false,
      load: 31.5,
    },
    {
      id: 'row-3',
      endTime: '2027-01-10T14:00',
      gradeId: GRADE_IDS.gC,
      plannedQty: 1600,
      transitionQty: null,
      transitionManual: false,
      load: 31.5,
    },
    {
      id: 'row-4',
      endTime: '2027-01-12T14:00',
      gradeId: GRADE_IDS.gD,
      plannedQty: 1500,
      transitionQty: null,
      transitionManual: false,
      load: 30.5,
    },
    {
      id: 'row-5',
      endTime: '2027-01-15T10:00',
      gradeId: GRADE_IDS.gE,
      plannedQty: 2000,
      transitionQty: null,
      transitionManual: false,
      load: 31.5,
    },
    {
      id: 'row-6',
      endTime: null,
      gradeId: null,
      plannedQty: null,
      transitionQty: null,
      transitionManual: false,
      load: 31.5,
    },
  ]
}

export function createSeedData(now: Date = new Date()): AppData {
  const timestamp = now.toISOString()
  return {
    schemaVersion: 1,
    meta: { updatedAt: timestamp },
    devices: [
      {
        id: SEED_DEVICE_ID,
        name: '示例装置A',
        code: 'A',
        note: '示例装置',
      },
      {
        id: 'dev-b',
        name: '示例装置B',
        code: 'B',
        note: '示例装置',
      },
    ],
    grades: [
      { id: GRADE_IDS.gA, name: '示例牌号A', deviceId: SEED_DEVICE_ID, defaultLoad: 31.5, note: '示例牌号' },
      { id: GRADE_IDS.gB, name: '示例牌号B', deviceId: SEED_DEVICE_ID, defaultLoad: 31.5, note: '示例牌号' },
      { id: GRADE_IDS.gC, name: '示例牌号C', deviceId: SEED_DEVICE_ID, defaultLoad: 31.5, note: '示例牌号' },
      { id: GRADE_IDS.gD, name: '示例牌号D', deviceId: SEED_DEVICE_ID, defaultLoad: 30.5, note: '示例牌号' },
      { id: GRADE_IDS.gE, name: '示例牌号E', deviceId: SEED_DEVICE_ID, defaultLoad: 31.5, note: '示例牌号' },
    ],
    transitions: [
      {
        id: 'tr-a-b',
        fromGradeId: GRADE_IDS.gA,
        toGradeId: GRADE_IDS.gB,
        mode: 'hours',
        value: 10,
        note: '过渡 10 小时，按当前负荷折算',
      },
      {
        id: 'tr-b-c',
        fromGradeId: GRADE_IDS.gB,
        toGradeId: GRADE_IDS.gC,
        mode: 'qty',
        value: 70,
        note: '固定过渡料量',
      },
      {
        id: 'tr-c-d',
        fromGradeId: GRADE_IDS.gC,
        toGradeId: GRADE_IDS.gD,
        mode: 'qty',
        value: 35,
        note: '固定过渡料量',
      },
      {
        id: 'tr-d-e',
        fromGradeId: GRADE_IDS.gD,
        toGradeId: GRADE_IDS.gE,
        mode: 'qty',
        value: 100,
        note: '固定过渡料量',
      },
    ],
    negativeList: [
      {
        id: 'neg-e-c',
        fromGradeId: GRADE_IDS.gE,
        toGradeId: GRADE_IDS.gC,
        reason: '示例规则：切回低熔指牌号前需先经过过渡牌号',
      },
      {
        id: 'neg-d-a',
        fromGradeId: GRADE_IDS.gD,
        toGradeId: GRADE_IDS.gA,
        reason: '示例规则：牌号跨度大，需增加清釜与过渡时间',
      },
      {
        id: 'neg-b-a',
        fromGradeId: GRADE_IDS.gB,
        toGradeId: GRADE_IDS.gA,
        reason: '示例规则：高熔指切回低熔指，需评估过渡料量',
      },
    ],
    schedules: {
      [scheduleKey(SEED_DEVICE_ID, SEED_YEAR, SEED_MONTH)]: {
        rows: createSampleRows(),
        updatedAt: timestamp,
        monthStartMode: 'custom',
        monthStartGradeId: GRADE_IDS.gA,
      },
    },
    settings: {
      workPeriods: [{ start: '08:00', end: '17:00' }],
      workDays: [1, 2, 3, 4, 5],
      theme: 'light',
    },
    sync: {
      provider: 'webdav',
      webdav: { url: '', username: '', password: '', remoteDir: 'ScheduleCalc' },
      smb: { path: '', username: '', password: '' },
      folder: { path: '' },
      account: '',
      syncCode: '',
      lastSyncAt: null,
    },
  }
}

export function createSeedStore(now: Date = new Date()): LocalStore {
  return {
    schemaVersion: 1,
    data: createSeedData(now),
    ui: {
      deviceId: SEED_DEVICE_ID,
      year: SEED_YEAR,
      month: SEED_MONTH,
    },
  }
}

export function createBlankRow(): ScheduleRow {
  return {
    id: `row-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    endTime: null,
    gradeId: null,
    plannedQty: null,
    transitionQty: null,
    transitionManual: false,
    load: null,
  }
}