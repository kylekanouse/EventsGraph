import { describe, it, expect } from 'vitest'
import { Message, MessageSchema, validateSnapshot } from '../../../../../../contract'
import EventsGraphDataRepo from '../../../EventsGraphDataRepo'
import { VARIANTS } from '../contexts/DummyDataBasic'

const open = (params: Record<string, unknown>): Message[] => {
  const messages: Message[] = []
  const close = EventsGraphDataRepo.openFeed({ collection: 'dummydata', context: 'dummydata-basic', isStream: false, params }, (m) => messages.push(m))
  void close
  return messages
}

describe('DummyData', () => {

  it.each(VARIANTS)('sends a valid snapshot of %s, then completes', (variant) => {
    const messages = open({ variant })
    expect(messages.map((m) => m.type)).toEqual(['snapshot', 'complete'])
    messages.forEach((m) => expect(MessageSchema.safeParse(m).success, JSON.stringify(m)).toBe(true))
    const snapshot = messages[0]
    expect(snapshot.type === 'snapshot' && validateSnapshot(snapshot.graph)).toBeUndefined()
  })

  it('falls back to the basic variant', () => {
    const [basic] = open({ variant: 'basic' })
    expect(open({})[0]).toEqual(basic)
    expect(open({ variant: 'unknown' })[0]).toEqual(basic)
  })

  it('offers its variants as an enum parameter', () => {
    const context = EventsGraphDataRepo.getManifests().find((m) => m.oracle.id === 'dummydata')?.contexts[0]
    expect(context?.streamable).toBe(false)
    expect(context?.params.properties.variant?.enum).toEqual([...VARIANTS])
  })
})
