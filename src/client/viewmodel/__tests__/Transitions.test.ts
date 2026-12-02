import { describe, it, expect } from 'vitest'
import Transitions, { TRANSITION_WINDOW_MS } from '../Transitions'
import Semantics from '../Semantics'
import { HEALTH_ONSET, HEALTH_RECOVERY } from '../../../contract'

const clock = () => {
  let now = 1000
  return { now: () => now, advance: (ms: number) => { now += ms } }
}

describe('Transitions', () => {

  it('derives an onset when health worsens and its recovery when it returns, each after the window', () => {
    const time = clock(), transitions = new Transitions(time.now)
    transitions.changed('hub', 'ok', 'critical')
    expect(transitions.due()).toEqual([])
    time.advance(TRANSITION_WINDOW_MS)
    expect(transitions.due()).toMatchObject([{ kind: HEALTH_ONSET, node: 'hub', outcome: 'error' }])
    transitions.changed('hub', 'critical', 'ok')
    time.advance(TRANSITION_WINDOW_MS)
    expect(transitions.due()).toMatchObject([{ kind: HEALTH_RECOVERY, node: 'hub', outcome: 'ok' }])
    expect(transitions.due()).toEqual([])
  })

  it('drops a derived transition when the source declares its own for the node, before or after it', () => {
    const time = clock(), transitions = new Transitions(time.now)
    transitions.changed('hub', 'ok', 'critical')
    time.advance(500)
    transitions.declared('hub')
    time.advance(TRANSITION_WINDOW_MS)
    expect(transitions.due()).toEqual([])
    transitions.declared('plant')
    time.advance(100)
    transitions.changed('plant', 'ok', 'warning')
    time.advance(TRANSITION_WINDOW_MS)
    expect(transitions.due()).toEqual([])
  })

  it('makes nothing of changes into unknown or inactive', () => {
    const time = clock(), transitions = new Transitions(time.now)
    transitions.changed('a', 'ok', 'unknown')
    transitions.changed('b', 'ok', 'inactive')
    time.advance(TRANSITION_WINDOW_MS)
    expect(transitions.due()).toEqual([])
  })

  it('reads a derived transition as notable, or as the entity type raises it, with its direction and pair', () => {
    const semantics = new Semantics(undefined, { version: '1.0.0', entities: [{ type: 'Hub', key: ['id'], transitions: 'major' }] })
    expect(semantics.occurrenceOf({ kind: HEALTH_ONSET, outcome: 'error' }, { kind: 'Hub' })).toEqual({ outcome: 'error', salience: 'major', direction: 'onset', pairs: HEALTH_RECOVERY })
    expect(semantics.occurrenceOf({ kind: HEALTH_RECOVERY, outcome: 'ok' }, { kind: 'Plant' })).toEqual({ outcome: 'ok', salience: 'notable', direction: 'recovery', pairs: HEALTH_ONSET })
    expect(semantics.activityLabel(HEALTH_ONSET)).toBe('Health worsened')
  })
})
