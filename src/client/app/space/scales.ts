import { AxisSpec } from '../../../contract'

const toNumber = (value: unknown, scale: AxisSpec['scale']): number | undefined => {
  if (scale === 'time') {
    const ms = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN
    return Number.isFinite(ms) ? ms : undefined
  }
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
  if (!Number.isFinite(n)) { return undefined }
  if (scale === 'log') { return n > 0 ? Math.log10(n) : undefined }
  return n
}

/**
 * axisValue
 *
 * @description Where a property's value falls on an axis: its domain mapped linearly onto its range, after the
 *              axis's scale (log, time); an ordinal axis spaces its listed values evenly across the range. Undefined
 *              when the value cannot be placed. Without a range, the value itself.
 */

export const axisValue = (axis: AxisSpec, value: unknown): number | undefined => {

  if (axis.scale === 'ordinal') {
    const order = axis.order ?? []
    const i = order.indexOf(String(value))
    if (i < 0) { return undefined }
    const [r0, r1] = axis.range ?? [0, Math.max(1, order.length - 1)]
    return order.length < 2 ? (r0 + r1) / 2 : r0 + (r1 - r0) * i / (order.length - 1)
  }

  const n = toNumber(value, axis.scale)
  if (n === undefined) { return undefined }
  if (!axis.range) { return n }
  const [d0, d1] = (axis.domain ?? [0, 1]).map((d) => axis.scale === 'log' ? Math.log10(Math.max(d, Number.MIN_VALUE)) : d)
  const [r0, r1] = axis.range
  return d1 === d0 ? r0 : r0 + (r1 - r0) * (n - d0) / (d1 - d0)
}

/**
 * axisInverse
 *
 * @description The value a place on an axis stands for: the inverse of axisValue for linear, log and time axes.
 *              Undefined for an ordinal axis, whose places stand for listed values rather than numbers, and for an axis
 *              whose range has no width.
 */

export const axisInverse = (axis: AxisSpec, place: number): number | undefined => {
  if (axis.scale === 'ordinal') { return undefined }
  if (!axis.range) { return place }
  const [r0, r1] = axis.range
  if (r1 === r0) { return undefined }
  const [d0, d1] = (axis.domain ?? [0, 1]).map((d) => axis.scale === 'log' ? Math.log10(Math.max(d, Number.MIN_VALUE)) : d)
  const n = d0 + (d1 - d0) * (place - r0) / (r1 - r0)
  return axis.scale === 'log' ? Math.pow(10, n) : n
}
