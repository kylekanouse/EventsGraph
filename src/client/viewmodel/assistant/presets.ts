import type { EntityDetails } from '../EntityDetails'

export interface Preset {
  id: string
  label: string
  question: string
}

/**
 * presetsFor
 *
 * @description Questions offered as buttons: about the selection when there is one, and about the whole scene.
 *              Generic words only; labels come from the scene.
 */

export const presetsFor = (selected: EntityDetails | undefined, hasScene: boolean): Preset[] => {
  const presets: Preset[] = []
  if (selected && !selected.removed) {
    presets.push({ id: 'explain', label: 'Explain this', question: 'Explain the selected entity: what it is, what its values say, and anything unusual about it.' })
    if (selected.header.kind) {
      const kind = selected.header.kindLabel || selected.header.kind
      presets.push({ id: 'only-kind', label: `Show only ${kind}`, question: `Show only nodes of the selected entity's kind (${selected.header.kind}).` })
    }
    selected.actions.filter((action) => action.effect === 'read').slice(0, 2).forEach((action) => {
      presets.push({ id: `read-${action.id}`, label: action.label, question: `Run the read action ${action.id} on the selected entity and summarise what it finds.` })
    })
  }
  if (hasScene) {
    presets.push({ id: 'stands-out', label: 'What stands out?', question: 'What stands out in the scene right now? Name the few entities that matter most and why.' })
  }
  return presets
}
