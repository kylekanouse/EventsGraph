import { DetailsDocument } from '../../contract'
import { AvailableAction, EntityDetails } from './EntityDetails'
import { formatValue, plural } from './format'
import { EntityRef } from './refs'
import type { LayerRow } from './Layers'
import type { ViewsState } from './views'
import type { SceneAction } from './actions'

export const ROWS_PER_PAGE: number = 6

export type HeadsetTab = 'summary' | 'fields' | 'links' | 'activity' | 'actions' | 'layers'

export const HEADSET_TABS: HeadsetTab[] = ['summary', 'fields', 'links', 'activity', 'actions', 'layers']

export const TAB_LABELS: Record<HeadsetTab, string> = { summary: 'Summary', fields: 'Fields', links: 'Links', activity: 'Activity', actions: 'Actions', layers: 'Layers' }

export type LayerCommand =
  | { kind: 'show', id: string, visible: boolean }
  | { kind: 'solo', id: string | undefined }
  | { kind: 'minimum', id: string, value: number }
  | { kind: 'view', id: string }
  | { kind: 'home' }
  | { kind: 'sound', muted?: boolean, majorOnly?: boolean, background?: boolean }
  | { kind: 'acknowledge' }
  | { kind: 'scene', intent: string, params: Record<string, string | number> }

// The sound controls and waiting major occurrences, as the Layers page offers them.
export interface SoundRows {
  muted: boolean
  majorOnly: boolean
  background: boolean
  waiting: number
}

// A row is text, and may do something when chosen: select an entity, run an action, or change the layers.
export interface PanelRow {
  label: string
  value: string
  select?: EntityRef
  action?: AvailableAction
  command?: LayerCommand
}

export type HeadsetPages = Record<HeadsetTab, PanelRow[][]>

const chunk = (rows: PanelRow[]): PanelRow[][] => {
  const pages: PanelRow[][] = []
  for (let i = 0; i < rows.length; i += ROWS_PER_PAGE) { pages.push(rows.slice(i, i + ROWS_PER_PAGE)) }
  return pages.length ? pages : [[]]
}

const fieldRow = (field: EntityDetails['fields'][number]): PanelRow => ({ label: field.unit ? `${field.label}, ${field.unit}` : field.label, value: field.display })

// A source's details document as panel rows: fields as they are, tables one row per line, links as actions.
export const documentRows = (document: DetailsDocument): PanelRow[] => document.sections.flatMap((section): PanelRow[] => {
  if ('fields' in section) { return section.fields.map((f) => ({ label: f.unit ? `${f.label}, ${f.unit}` : f.label, value: formatValue(f.value) })) }
  if ('table' in section) { return section.table.rows.map((row) => ({ label: formatValue(row[0]), value: row.slice(1).map((cell) => formatValue(cell)).join(' · ') })) }
  return section.links.map((link) => ({ label: link.title, value: 'opens in the browser', action: { id: 'link:' + link.url, label: link.title, effect: 'navigate', url: link.url } }))
})

/**
 * pagesOf
 *
 * @description The same EntityDetails the desktop shows, cut into headset pages of at most six rows per tab, so the
 *              panel never reflows when values change and text stays at a readable size.
 */

export const pagesOf = (details: EntityDetails | undefined, extra: DetailsDocument | undefined, layers: PanelRow[] = []): HeadsetPages => {
  if (!details) { return { summary: [[]], fields: [[]], links: [[]], activity: [[]], actions: [[]], layers: chunk(layers) } }
  const summary: PanelRow[] = [
    ...(details.header.kindLabel ? [{ label: 'Kind', value: details.header.kindLabel }] : []),
    ...details.summary.map(fieldRow),
    { label: 'Errors, last 60 s', value: String(details.activity.errors60s) },
  ]
  const activity: PanelRow[] = [
    ...Object.entries(details.activity.counts).map(([kind, count]) => ({ label: details.activity.labels?.[kind] ?? kind, value: plural(count, 'in the last minute', 'in the last minute') })),
    ...details.activity.fields.map((field) => ({ label: `Mean ${field.label}${field.unit ? `, ${field.unit}` : ''}`, value: field.display })),
  ]
  return {
    summary: chunk(summary),
    fields: chunk(details.fields.map(fieldRow)),
    links: chunk(details.connections.map((c) => ({ label: c.phrase, value: c.title, select: c.ref }))),
    activity: chunk(activity.length ? activity : [{ label: 'No activity', value: 'in the last minute' }]),
    actions: chunk([
      ...details.actions.map((action): PanelRow => action.effect === 'write' ? { label: action.label, value: 'confirm on desktop' }
        : action.params ? { label: action.label, value: 'open on desktop' } : { label: action.label, value: action.effect === 'navigate' ? 'opens in the browser' : 'asks the source', action }),
      ...(extra ? documentRows(extra) : []),
    ]),
    layers: chunk(layers),
  }
}

export const tabsWithContent = (pages: HeadsetPages): HeadsetTab[] =>
  (Object.keys(pages) as HeadsetTab[]).filter((tab) => pages[tab].some((page) => page.length > 0))

const HEADSET_STEP: number = 0.5

// The next minimum a headset row offers: up a step, and back to the lowest past the highest.
const nextMinimum = (filter: NonNullable<LayerRow['filter']>): number => {
  const next = Math.round((filter.value + HEADSET_STEP) * 10) / 10
  return next > filter.domain[1] ? filter.domain[0] : next
}

/**
 * layerRows
 *
 * @description The Layers page for the headset: major occurrences waiting to be acknowledged and the sound controls,
 *              the context's scene reads, one row per value of an enumerated one and others to open on desktop, and
 *              its scene writes to confirm on desktop,
 *              the view and home, then each layer with its show or hide, the filters a step at a time, solo for source
 *              sub-layers, and the credits owed.
 */

export const layerRows = (rows: LayerRow[], views: ViewsState, credits: string[], sound?: SoundRows, scene: SceneAction[] = []): PanelRow[] => {
  const current = views.options.find((option) => option.id === views.current)
  const out: PanelRow[] = []
  if (sound) {
    if (sound.waiting) { out.push({ label: `Waiting: ${sound.waiting} major`, value: 'acknowledge all', command: { kind: 'acknowledge' } }) }
    out.push({ label: `Sound: ${sound.muted ? 'muted' : 'on'}`, value: sound.muted ? 'turn on' : 'mute', command: { kind: 'sound', muted: !sound.muted } })
    out.push({ label: `Cues: ${sound.majorOnly ? 'major only' : 'notable and major'}`, value: sound.majorOnly ? 'hear notable too' : 'major only', command: { kind: 'sound', majorOnly: !sound.majorOnly } })
    out.push({ label: `Background: ${sound.background ? 'on' : 'off'}`, value: sound.background ? 'turn off' : 'turn on', command: { kind: 'sound', background: !sound.background } })
  }
  scene.forEach((action) => {
    if (action.effect === 'write') { out.push({ label: `Scene: ${action.label}`, value: 'confirm on desktop' }); return }
    if (action.params) { out.push({ label: `Scene: ${action.label}`, value: 'open on desktop' }); return }
    if (!action.param) { out.push({ label: `Scene: ${action.label}`, value: 'run', command: { kind: 'scene', intent: action.id, params: {} } }); return }
    const { name, title, options } = action.param
    options.forEach((option) => out.push({ label: `Scene: ${action.label}`, value: `${title} ${option}`, command: { kind: 'scene', intent: action.id, params: { [name]: option } } }))
  })
  out.push(...views.options.filter((option) => option.id !== views.current)
    .map((option): PanelRow => ({ label: `View: ${current?.label ?? 'none'}`, value: `switch to ${option.label}`, command: { kind: 'view', id: option.id } })))
  if (views.options.length) { out.push({ label: 'Home', value: 'back to where the view starts', command: { kind: 'home' } }) }
  const soloed = rows.find((row) => row.soloed)
  if (soloed) { out.push({ label: `Solo: ${soloed.label}`, value: 'end the solo', command: { kind: 'solo', id: undefined } }) }
  rows.forEach((row) => {
    const band = row.band === 'derived' ? 'Derived: ' : row.band === 'foundation' ? 'Foundation: ' : row.depth ? '- ' : ''
    out.push({ label: `${band}${row.label}`, value: `${row.visible ? 'shown' : 'hidden'}${row.count !== undefined ? `, ${row.count}` : ''}`, command: { kind: 'show', id: row.id, visible: !row.visible } })
    if (row.filter) { out.push({ label: `- ${row.filter.label}`, value: `${row.filter.value.toFixed(1)}, raise`, command: { kind: 'minimum', id: row.id, value: nextMinimum(row.filter) } }) }
    if (row.soloable && row.depth === 1 && !row.soloed) { out.push({ label: `- Solo ${row.label}`, value: 'show only these', command: { kind: 'solo', id: row.id } }) }
  })
  credits.forEach((credit) => out.push({ label: 'Credit', value: credit }))
  return out
}
