import * as jmespath from 'jmespath'

export type Evaluate = (data: unknown) => unknown

const defined = (value: unknown): boolean => value !== undefined && value !== null

const text = (value: unknown): string | undefined => typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined

const arithmetic = (a: unknown, b: unknown, op: (x: number, y: number) => number): number | undefined => {
  if (typeof a !== 'number' || typeof b !== 'number') { return undefined }
  const n = op(a, b)
  return Number.isFinite(n) ? n : undefined
}

// The helpers JMESPath lacks, registered here and nowhere else: configuration can call them, never define them.
const HELPERS: Record<string, (...args: unknown[]) => unknown> = {
  // Milliseconds since the epoch, from milliseconds or an ISO 8601 time.
  epochMs: (value) => {
    if (typeof value === 'number' && Number.isFinite(value)) { return value }
    const ms = typeof value === 'string' ? Date.parse(value) : NaN
    return Number.isFinite(ms) ? ms : undefined
  },
  iso: (value) => typeof value === 'number' && Number.isFinite(value) ? new Date(value).toISOString() : undefined,
  string: (value) => text(value),
  number: (value) => {
    const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
    return Number.isFinite(n) ? n : undefined
  },
  bool: (value) => defined(value) ? value === true || value === 1 || value === 'true' || value === '1' : undefined,
  lower: (value) => text(value)?.toLowerCase(),
  upper: (value) => text(value)?.toUpperCase(),
  title: (value) => text(value)?.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()),
  // Undefined when any part is missing, so a key is never half made.
  concat: (...parts) => parts.every((part) => text(part) !== undefined) ? parts.map((part) => text(part)).join('') : undefined,
  join: (list, separator) => Array.isArray(list) ? list.map(text).filter((v) => v !== undefined).join(text(separator) ?? ',') : undefined,
  round: (value, digits) => typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(typeof digits === 'number' ? Math.max(0, Math.min(10, digits)) : 0)) : undefined,
  fixed: (value, digits) => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(typeof digits === 'number' ? Math.max(0, Math.min(10, digits)) : 0) : undefined,
  coalesce: (...values) => values.find(defined),
  add: (a, b) => arithmetic(a, b, (x, y) => x + y),
  sub: (a, b) => arithmetic(a, b, (x, y) => x - y),
  mul: (a, b) => arithmetic(a, b, (x, y) => x * y),
  div: (a, b) => arithmetic(a, b, (x, y) => y === 0 ? NaN : x / y),
}

export const HELPER_NAMES: string[] = Object.keys(HELPERS)

export class ExpressionError extends Error {}

// Splits a helper's arguments at the commas outside quotes and brackets.
const splitArgs = (inner: string): string[] => {
  const args: string[] = []
  let depth = 0, quote: string | undefined, start = 0
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i]
    if (quote) { if (c === '\\') { i++ } else if (c === quote) { quote = undefined } continue }
    if (c === "'" || c === '"' || c === '`') { quote = c } else if ('([{'.includes(c)) { depth++ } else if (')]}'.includes(c)) { depth-- } else if (c === ',' && depth === 0) { args.push(inner.slice(start, i)); start = i + 1 }
  }
  if (quote || depth !== 0) { throw new ExpressionError(`unbalanced quotes or brackets in ${inner}`) }
  const last = inner.slice(start)
  return last.trim() === '' && args.length === 0 ? [] : [...args, last]
}

const HELPER_CALL = /^@([A-Za-z]+)\(([\s\S]*)\)$/

/**
 * compile
 *
 * @description An expression as a function of one item: JMESPath, or `@helper(arg, …)` whose arguments are
 *              expressions in turn (a bare number is a number). Null comes back as undefined. Throws when the
 *              expression cannot be read or names a helper that is not registered, so configuration fails at load.
 */

export const compile = (expression: string): Evaluate => {
  const source = expression.trim()
  const call = HELPER_CALL.exec(source)
  if (call) {
    const helper = HELPERS[call[1]]
    if (!helper) { throw new ExpressionError(`no helper @${call[1]}; the helpers are ${HELPER_NAMES.join(', ')}`) }
    const args = splitArgs(call[2]).map((arg): Evaluate => {
      const trimmed = arg.trim()
      if (/^-?\d+(\.\d+)?$/.test(trimmed)) { const n = Number(trimmed); return () => n }
      return compile(trimmed)
    })
    return (data) => {
      const value = helper(...args.map((arg) => arg(data)))
      return value === null ? undefined : value
    }
  }
  try {
    (jmespath as unknown as { compile(expression: string): unknown }).compile(source)
  } catch (err) {
    throw new ExpressionError(`${source}: ${(err as Error).message}`)
  }
  return (data) => {
    try {
      const value = jmespath.search(data, source)
      return value === null ? undefined : value
    } catch {
      return undefined
    }
  }
}

export const compileAll = (expressions: Record<string, string>): Record<string, Evaluate> =>
  Object.fromEntries(Object.entries(expressions).map(([name, expression]) => {
    try { return [name, compile(expression)] } catch (err) { throw new ExpressionError(`${name}: ${(err as Error).message}`) }
  }))
