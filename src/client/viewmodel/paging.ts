import { DetailsDocument } from '../../contract'
import { AvailableAction, EntityDetails } from './EntityDetails'
import { formatValue, plural } from './format'
import { EntityRef } from './refs'

export const ROWS_PER_PAGE: number = 6

export type HeadsetTab = 'summary' | 'fields' | 'links' | 'activity' | 'actions'

export const HEADSET_TABS: HeadsetTab[] = ['summary', 'fields', 'links', 'activity', 'actions']

export const TAB_LABELS: Record<HeadsetTab, string> = { summary: 'Summary', fields: 'Fields', links: 'Links', activity: 'Activity', actions: 'Actions' }

// A row is text, and may do something when chosen: select an entity or run an action.
export interface PanelRow {
  label: string
  value: string
  select?: EntityRef
  action?: AvailableAction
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

export const pagesOf = (details: EntityDetails, extra: DetailsDocument | undefined): HeadsetPages => {
  const summary: PanelRow[] = [
    ...(details.header.kindLabel ? [{ label: 'Kind', value: details.header.kindLabel }] : []),
    ...details.summary.map(fieldRow),
    { label: 'Errors, last 60 s', value: String(details.activity.errors60s) },
  ]
  const activity: PanelRow[] = [
    ...Object.entries(details.activity.counts).map(([kind, count]) => ({ label: kind, value: plural(count, 'in the last minute', 'in the last minute') })),
    ...details.activity.fields.map((field) => ({ label: `Mean ${field.label}${field.unit ? `, ${field.unit}` : ''}`, value: field.display })),
  ]
  return {
    summary: chunk(summary),
    fields: chunk(details.fields.map(fieldRow)),
    links: chunk(details.connections.map((c) => ({ label: c.phrase, value: c.title, select: c.ref }))),
    activity: chunk(activity.length ? activity : [{ label: 'No activity', value: 'in the last minute' }]),
    actions: chunk([
      ...details.actions.map((action) => ({ label: action.label, value: action.effect === 'navigate' ? 'opens in the browser' : 'asks the source', action })),
      ...(extra ? documentRows(extra) : []),
    ]),
  }
}

export const tabsWithContent = (pages: HeadsetPages): HeadsetTab[] =>
  (Object.keys(pages) as HeadsetTab[]).filter((tab) => tab === 'summary' || pages[tab].some((page) => page.length > 0))
