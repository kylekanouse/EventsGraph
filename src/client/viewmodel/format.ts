export type ValueFormat = 'number' | 'percent' | 'duration' | 'bytes' | 'time'

const number = (value: number): string => {
  const abs = Math.abs(value)
  const digits = abs >= 100 || Number.isInteger(value) ? 0 : abs >= 10 ? 1 : abs >= 1 ? 2 : 3
  return value.toLocaleString('en-US', { maximumFractionDigits: digits })
}

const duration = (ms: number): string => {
  if (Math.abs(ms) < 1000) { return `${number(ms)} ms` }
  if (Math.abs(ms) < 60000) { return `${number(ms / 1000)} s` }
  if (Math.abs(ms) < 3600000) { return `${number(ms / 60000)} min` }
  return `${number(ms / 3600000)} h`
}

const bytes = (n: number): string => {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0, value = n
  while (Math.abs(value) >= 1024 && i < units.length - 1) { value /= 1024; i++ }
  return `${number(value)} ${units[i]}`
}

export const formatValue = (value: unknown, options: { format?: ValueFormat, unit?: string } = {}): string => {
  if (value === undefined || value === null || value === '') { return '—' }
  if (typeof value === 'boolean') { return value ? 'yes' : 'no' }
  if (typeof value === 'number' && Number.isFinite(value)) {
    switch (options.format) {
      case 'percent': return `${number(value * 100)}%`
      case 'duration': return duration(value)
      case 'bytes': return bytes(value)
      case 'time': return new Date(value).toISOString()
      default: return options.unit ? `${number(value)} ${options.unit}` : number(value)
    }
  }
  if (typeof value === 'string' && options.format === 'time') {
    const t = Date.parse(value)
    return Number.isNaN(t) ? value : new Date(t).toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z')
  }
  return String(value)
}

export const relativeTime = (atMs: number, nowMs: number): string => {
  const s = Math.max(0, Math.round((nowMs - atMs) / 1000))
  if (s < 5) { return 'just now' }
  if (s < 60) { return `${s} s ago` }
  if (s < 3600) { return `${Math.floor(s / 60)} min ago` }
  return `${Math.floor(s / 3600)} h ago`
}

export const clockTime = (atMs: number): string => {
  const d = new Date(atMs)
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':')
}

export const plural = (n: number, one: string, many: string = one + 's'): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
