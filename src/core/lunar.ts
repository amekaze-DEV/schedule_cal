import { Lunar, Solar } from 'lunar-javascript'
import { pad2 } from './datetime'

const SOLAR_FESTIVAL_SHORT: Record<string, string> = {
  元旦节: '元旦',
  情人节: '情人节',
  妇女节: '妇女节',
  植树节: '植树节',
  消费者权益日: '消费者权益日',
  愚人节: '愚人节',
  劳动节: '劳动节',
  青年节: '青年节',
  护士节: '护士节',
  儿童节: '儿童节',
  建党节: '建党节',
  建军节: '建军节',
  教师节: '教师节',
  国庆节: '国庆节',
  万圣节前夜: '万圣夜',
  万圣节: '万圣节',
  平安夜: '平安夜',
  圣诞节: '圣诞节',
}

const LUNAR_FESTIVAL_SHORT: Record<string, string> = {
  春节: '春节',
  元宵节: '元宵',
  龙头节: '龙抬头',
  上巳节: '上巳',
  端午节: '端午',
  七夕节: '七夕',
  中元节: '中元',
  中秋节: '中秋',
  重阳节: '重阳',
  寒衣节: '寒衣',
  下元节: '下元',
  腊八节: '腊八',
  小年: '小年',
  除夕: '除夕',
}

function normalizeFestival(name: string, map: Record<string, string>): string {
  return map[name] ?? name.replace(/节$/, '')
}

export interface LunarInfo {
  lunarDay: string
  lunarFull: string
  lunarLabel: string
  solarTerm: string
  festivals: string[]
}

/**
 * 日历副标签优先级：农历节日 / 公历节日 > 节气 > 农历日。
 * 例：2027-01-01 显示“元旦”，2027-01-05 显示“小寒”，其余显示“廿八”等。
 */
export function getLunarInfo(date: Date): LunarInfo {
  try {
    const solar = Solar.fromYmd(date.getFullYear(), date.getMonth() + 1, date.getDate())
    const lunar = solar.getLunar()
    const lunarDay = lunar.getDayInChinese()
    const lunarMonth = lunar.getMonthInChinese()
    const jieQi = lunar.getJieQi() || ''
    const lunarFestivals = (lunar.getFestivals?.() ?? []).map((f) => normalizeFestival(f, LUNAR_FESTIVAL_SHORT))
    const solarFestivals = (solar.getFestivals?.() ?? []).map((f) => normalizeFestival(f, SOLAR_FESTIVAL_SHORT))
    const festivals = [...lunarFestivals, ...solarFestivals]
    const label = festivals[0] ?? jieQi ?? lunarDay
    return {
      lunarDay,
      lunarFull: `农历${lunarMonth}月${lunarDay}`,
      lunarLabel: label,
      solarTerm: jieQi,
      festivals,
    }
  } catch {
    return { lunarDay: '', lunarFull: '', lunarLabel: '', solarTerm: '', festivals: [] }
  }
}

/** 农历年月日转公历日期键 YYYY-MM-DD，用于推算未收录年份的节假日日期 */
export function lunarToSolarKey(lunarYear: number, lunarMonth: number, lunarDay: number): string | null {
  try {
    const solar = Lunar.fromYmd(lunarYear, lunarMonth, lunarDay).getSolar()
    return `${solar.getYear()}-${pad2(solar.getMonth())}-${pad2(solar.getDay())}`
  } catch {
    return null
  }
}

/** 在指定公历月份内定位二十四节气日期，返回 YYYY-MM-DD */
export function solarTermKey(solarYear: number, term: string, monthHint: number): string | null {
  for (let day = 1; day <= 31; day++) {
    const date = new Date(solarYear, monthHint - 1, day)
    if (date.getMonth() !== monthHint - 1) break
    try {
      if (Solar.fromYmd(solarYear, monthHint, day).getLunar().getJieQi() === term) {
        return `${solarYear}-${pad2(monthHint)}-${pad2(day)}`
      }
    } catch {
      return null
    }
  }
  return null
}
