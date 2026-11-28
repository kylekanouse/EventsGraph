import { describe, it, expect } from 'vitest'
import { Payload, PayloadSchema, validateSnapshot } from '../../../../../contract'
import { buildRegistry } from '../../..'
import { VARIANTS } from '../dummyData'

const registry = buildRegistry()

const open = async (params: Record<string, unknown>): Promise<Payload[]> => {
  const payloads: Payload[] = []
  await registry.open({ collection: 'dummydata', context: 'dummydata-basic', isStream: false, params }, (p) => payloads.push(p))
  return payloads
}

describe('DummyData', () => {

  it.each([...VARIANTS])('sends a valid snapshot of %s, then completes', async (variant) => {
    const payloads = await open({ variant })
    expect(payloads.map((p) => p.type)).toEqual(['snapshot', 'complete'])
    payloads.forEach((p) => expect(PayloadSchema.safeParse(p).success, JSON.stringify(p)).toBe(true))
    const snapshot = payloads[0]
    expect(snapshot.type === 'snapshot' && validateSnapshot(snapshot.graph)).toBeUndefined()
  })

  it('uses the basic variant when none is given, and refuses one it does not have', async () => {
    const [basic] = await open({ variant: 'basic' })
    expect((await open({}))[0]).toEqual(basic)
    await expect(open({ variant: 'unknown' })).rejects.toThrow('variant must be one of basic, request, singleNode')
  })

  it('offers its variants as an enum parameter', () => {
    const context = registry.listManifests().find((m) => m.oracle.id === 'dummydata')?.contexts[0]
    expect(context?.streamable).toBe(false)
    expect(context?.params.properties.variant?.enum).toEqual([...VARIANTS])
  })
})
