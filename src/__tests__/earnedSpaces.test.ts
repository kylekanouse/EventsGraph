import { describe, expect, it } from 'vitest'
import { describeField } from '../contract'
import { buildRegistry } from '../server/sources'
import { graphFor } from '../server/sources/inprocess/numbercloud/adapter/project'
import Semantics from '../client/viewmodel/Semantics'
import { earnedViews } from '../client/app/space/earned'
import { mergeById, patchView } from '../compose/views'

// Earned spaces over the built-in sources: only a source that says a field is a value on a number line earns one.

describe('earned number lines over the built-in sources', () => {

  const manifests = buildRegistry().listManifests()

  it('are earned by no built-in context but the number cloud, the only one whose fields declare coordinate value', () => {
    const declaring = manifests.flatMap((m) => m.contexts.filter((c) => (c.fields?.node ?? []).map(describeField).some((f) => f.coordinate === 'value')).map((c) => `${m.oracle.id}/${c.id}`))
    expect(declaring).toEqual(['numbercloud/integers'])
  })

  it('earn the number cloud both lines, fitted to its size, and never change the view it opens on', () => {
    const context = manifests.find((m) => m.oracle.id === 'numbercloud')?.contexts[0]
    const semantics = new Semantics(context)
    const shown = graphFor('small').nodes.map((node) => semantics.coordinatesOf(node))
    const earned = earnedViews(shown)
    expect(earned.map((v) => v.id)).toEqual(['network', 'line', 'line-log'])
    expect(earned[1].space.system === 'cartesian' && earned[1].space.x?.domain).toEqual([2, 2000])
    const declared = (context?.views ?? []) as typeof earned
    const offered = mergeById(earned, declared, patchView)
    expect(declared[0].id).toBe('cloud')
    expect(offered.map((v) => v.id)).toEqual(['network', 'line', 'line-log', ...declared.map((v) => v.id)])
  })
})
