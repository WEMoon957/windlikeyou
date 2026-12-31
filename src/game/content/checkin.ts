/**
 * 每日签到的奖励曲线与自然日口径（本地模式使用）。
 * 与服务端 server/src/modules/checkin/service.ts 保持同一套常量与公式：
 * 连续签到越久奖励越高（2 / 3 / 4 / 5，封顶 5），会员期间翻倍；自然日按东八区计算。
 */
export const CHECKIN_REWARD_CODE = 'insight'

const BASE_REWARD = 2
const MAX_STREAK_BONUS = 3

export const checkinReward = (streak: number, member: boolean): number =>
  (BASE_REWARD + Math.min(Math.max(streak, 1) - 1, MAX_STREAK_BONUS)) * (member ? 2 : 1)

/** 自然日（Asia/Shanghai）：避免跨时区在同一天重复领取 */
export const shanghaiDay = (input: Date | string): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(typeof input === 'string' ? new Date(input) : input)

/** 日期加减（按 UTC 日历计算，避免夏令时与本地时区干扰） */
export const shiftDay = (day: string, delta: number): string => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10)
}
