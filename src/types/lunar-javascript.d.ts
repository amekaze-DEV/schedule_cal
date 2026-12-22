declare module 'lunar-javascript' {
  export class Lunar {
    static fromYmd(lunarYear: number, lunarMonth: number, lunarDay: number): Lunar
    getSolar(): Solar
    getDayInChinese(): string
    getMonthInChinese(): string
    getJieQi(): string
    getFestivals(): string[]
    getYearInGanZhi(): string
    getYearShengXiao(): string
  }

  export class Solar {
    static fromYmd(year: number, month: number, day: number): Solar
    static fromDate(date: Date): Solar
    getYear(): number
    getMonth(): number
    getDay(): number
    getLunar(): Lunar
    getFestivals(): string[]
    getOtherFestivals(): string[]
  }
}
