import { BROWSER_NODE_PREFIX } from '../composition'
import { EntityRef, isNodeRef } from '../refs'
import { clean } from '../sceneCommands'
import type { SceneFacts } from './ports'

export interface SceneBrief {
  text: string
  tokens: number
}

export const BRIEF_TOKENS: number = 2500

const LABEL_MAX: number = 120

// A rough count, about four characters a token, so the brief stays inside its budget without a tokenizer.
export const estimateTokens = (text: string): number => Math.ceil(text.length / 4)

const own = (ref: EntityRef): string => {
  const id = isNodeRef(ref) ? ref.node : ref.link.source
  return id.startsWith(BROWSER_NODE_PREFIX) ? ' (the viewer\'s own data)' : ''
}

/**
 * buildBrief
 *
 * @description The scene as a compact description for the latest question: counts, health, the selection, the
 *              entities in the worst state, the legend and the leading entities of the dominant kind. Sections are
 *              dropped from the least important while the brief is over budget. Entities are named by handle.
 */

export const buildBrief = (facts: SceneFacts, name: (ref: EntityRef) => string, budget: number = BRIEF_TOKENS): SceneBrief => {

  const label = (text: unknown): string => clean(text, LABEL_MAX)
  const entity = (ref: EntityRef, title: string): string => `${name(ref)} ${label(title)}${own(ref)}`
  const { overview } = facts

  const essentials: string[] = [
    `Nodes: ${overview.nodes}${facts.view ? `; view: ${facts.view}` : ''}`,
    overview.kinds.length ? `By kind: ${overview.kinds.map((k) => `${k.kind || '(none)'} (${label(k.label)}) ${k.count}`).join(', ')}` : 'The scene is empty.',
    facts.kindsOff.length ? `Hidden kinds: ${facts.kindsOff.join(', ')}` : '',
    Object.keys(overview.health).length ? `Health: ${Object.entries(overview.health).map(([health, count]) => `${health} ${count}`).join(', ')}` : '',
    `Activity: ${facts.rate.toFixed(1)} per second; errors in the last 60 s: ${facts.errors60s}`,
  ].filter(Boolean)

  const selected = facts.selected && !facts.selected.removed ? facts.selected : undefined
  const selection: string[] = selected ? [
    `Selected: ${entity(selected.ref, selected.header.title)}${selected.header.kind ? `, kind ${selected.header.kind}` : ''}${selected.header.health ? `, health ${selected.header.health}` : ''}`,
    ...[...selected.summary, ...selected.fields].filter((f) => f.value !== undefined && f.value !== null && f.value !== '').slice(0, 16)
      .map((f) => `  ${label(f.label)} (${f.key}): ${label(f.display)}${f.unit ? ` ${f.unit}` : ''}`),
    ...selected.connections.slice(0, 5).map((c) => `  ${label(c.phrase)} ${entity(c.ref, c.title)}`),
    ...(selected.actions.some((a) => a.effect === 'read') ? [`  Reads it offers: ${selected.actions.filter((a) => a.effect === 'read').map((a) => `${a.id} (${label(a.label)})`).join(', ')}`] : []),
  ] : ['Nothing is selected.']

  const worst: string[] = overview.worst.length ? [
    'Worst state:',
    ...overview.worst.slice(0, 10).map((w) => `  ${entity(w.ref, w.title)}${w.health ? `, ${w.health}` : ''}${w.errors60s ? `, ${w.errors60s} errors in 60 s` : ''}`),
  ] : []

  const legend: string[] = facts.legend.filter((section) => section.title !== 'Kinds' && section.rows.length).slice(0, 4).map((section) =>
    `Legend, ${label(section.title)}: ${section.rows.slice(0, 8).map((row) => label(row.detail ? `${row.label} (${row.detail})` : row.label)).join(', ')}`)

  const ranked: string[] = facts.ranked?.rows.length ? [
    `Leading ${facts.ranked.kind}${facts.ranked.by ? ` by ${facts.ranked.by}` : ' by recent activity'}:`,
    ...facts.ranked.rows.slice(0, 20).map((row) => `  ${entity(row.ref, row.title)}${row.values.length ? ': ' + row.values.slice(0, 3).map((v) => `${label(v.label)} ${label(v.value)}${v.unit ? ` ${v.unit}` : ''}`).join(', ') : ''}`),
  ] : []

  const few: string[] = (facts.few ?? []).flatMap((group) => [
    `All ${group.kind}:`,
    ...group.rows.map((row) => `  ${entity(row.ref, row.title)}${row.values.length ? ': ' + row.values.slice(0, 3).map((v) => `${label(v.label)} ${label(v.value)}${v.unit ? ` ${v.unit}` : ''}`).join(', ') : ''}`),
  ])

  // Least important last: dropped first when over budget.
  const sections = [essentials, selection, worst, few, legend, ranked]
  const render = (parts: string[][]): string => ['<scene_data>', ...parts.flat(), '</scene_data>'].join('\n')
  let text = render(sections)
  while (estimateTokens(text) > budget && sections.length > 2) {
    sections.pop()
    text = render(sections)
  }
  if (estimateTokens(text) > budget) { text = text.slice(0, budget * 4 - '\n</scene_data>'.length) + '\n</scene_data>' }
  return { text, tokens: estimateTokens(text) }
}
