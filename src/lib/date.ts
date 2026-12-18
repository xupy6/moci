const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const
const SHORT_WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const

/** Local calendar day in YYYY-MM-DD (never UTC, so late-night study counts on the right day). */
export function dayKey(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addDays(date: Date, amount: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + amount)
  return next
}

export function dayOffsetKey(amount: number, from: Date = new Date()): string {
  return dayKey(addDays(from, amount))
}

export function startOfDay(date: Date = new Date()): Date {
  const next = new Date(date)
  next.setHours(0, 0, 0, 0)
  return next
}

export function formatDateCN(date: Date = new Date()): string {
  return `${date.getMonth() + 1}月${date.getDate()}日 · ${WEEKDAYS[date.getDay()]}`
}

export function shortWeekday(date: Date): string {
  return SHORT_WEEKDAYS[date.getDay()]
}

export function greeting(date: Date = new Date()): string {
  const hour = date.getHours()
  if (hour < 5) return '夜深了'
  if (hour < 11) return '早上好'
  if (hour < 13) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

export function readingTime(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60))
  if (mins < 60) return `${mins} 分钟`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m ? `${h} 小时 ${m} 分钟` : `${h} 小时`
}

export function formatCount(n: number): string {
  return n.toLocaleString('en-US')
}

export function formatRelativeDay(target: number, now: number = Date.now()): string {
  const diff = target - now
  if (diff <= 0) return '现在'
  const mins = Math.ceil(diff / 60000)
  if (mins < 60) return `${mins} 分钟后`
  const hours = Math.ceil(mins / 60)
  if (hours < 24) return `${hours} 小时后`
  const days = Math.ceil(hours / 24)
  if (days === 1) return '明天'
  if (days < 30) return `${days} 天后`
  return new Date(target).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}
