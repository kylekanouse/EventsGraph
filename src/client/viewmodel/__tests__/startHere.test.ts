import { describe, expect, it } from 'vitest'
import { Manifest } from '../../../contract'
import { startHere } from '../startHere'

const manifests = [{
  contractVersion: '9', oracle: { id: 'plant', label: 'Plant' },
  contexts: [{ id: 'live', label: 'Live', streamable: true, params: { type: 'object', properties: {} } }],
}] as Manifest[]

describe('startHere', () => {

  it('offers the first featured context, with its params and the source it comes from', () => {
    expect(startHere([{ oracle: 'plant', context: 'live', label: 'A pump fails', params: { story: 'pump' } }, { oracle: 'plant', context: 'live' }], manifests))
      .toEqual({ title: 'A pump fails', source: 'Plant', request: { oracle: 'plant', context: 'live', params: { story: 'pump' } } })
  })

  it('passes over a context no manifest serves, and names one without a label by its context', () => {
    expect(startHere([{ oracle: 'gone', context: 'live' }, { oracle: 'plant', context: 'live' }], manifests))
      .toEqual({ title: 'Live', source: 'Plant', request: { oracle: 'plant', context: 'live', params: {} } })
  })

  it('offers nothing when nothing is featured', () => {
    expect(startHere([], manifests)).toBeUndefined()
  })
})
