import type { LayerState } from '../viewmodel/Layers'

export interface Remembered {
  view?: string
  layers?: LayerState
}

export interface Memory {
  load(context: string): Remembered
  save(context: string, value: Remembered): void
}

const PREFIX: string = 'eventsgraph:view:'

const record = <T>(value: unknown, ok: (v: unknown) => v is T): Record<string, T> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value as Record<string, unknown>).filter((entry): entry is [string, T] => ok(entry[1])))
    : {}

const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean'

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

// Storage is the viewer's to clear or block, so anything unreadable is treated as nothing remembered.
const parse = (text: string | null): Remembered => {
  if (!text) { return {} }
  try {
    const raw = JSON.parse(text) as { view?: unknown, layers?: { visible?: unknown, opacity?: unknown, min?: unknown, solo?: unknown } }
    const layers = raw.layers && typeof raw.layers === 'object'
      ? { visible: record(raw.layers.visible, isBoolean), opacity: record(raw.layers.opacity, isNumber), min: record(raw.layers.min, isNumber), ...(typeof raw.layers.solo === 'string' ? { solo: raw.layers.solo } : {}) }
      : undefined
    return { ...(typeof raw.view === 'string' ? { view: raw.view } : {}), ...(layers ? { layers } : {}) }
  } catch {
    return {}
  }
}

/**
 * browserMemory
 *
 * @description The viewer's view and layer state per context, in browser storage. Never required: without storage,
 *              or with it blocked, nothing is remembered.
 */

export const browserMemory = (storage: () => Storage | undefined = () => window.localStorage): Memory => ({
  load: (context) => {
    try { return parse(storage()?.getItem(PREFIX + context) ?? null) } catch { return {} }
  },
  save: (context, value) => {
    try { storage()?.setItem(PREFIX + context, JSON.stringify({ view: value.view, layers: value.layers })) } catch { /* storage full or blocked */ }
  },
})
