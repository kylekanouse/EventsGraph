import { describe, expect, it } from 'vitest'
import { ParamsSchema } from '../../../contract'
import IntentForm, { checkForm, formValues, typedParams } from '../intentForm'

const SCHEMA: ParamsSchema = {
  type: 'object',
  properties: {
    radiusKm: { type: 'number', title: 'Radius (km)', default: 300, minimum: 10, maximum: 1000 },
    terms: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    strict: { type: 'boolean' },
  },
  required: ['terms'],
}

const READ = { intent: 'nearby', label: 'Nearby', params: SCHEMA }

describe('intent form values', () => {

  it('start from what was given, then defaults, then empty for the type', () => {
    expect(formValues(SCHEMA)).toEqual({ radiusKm: 300, terms: '', tags: [], strict: false })
    expect(formValues(SCHEMA, { terms: 'pump' })).toMatchObject({ terms: 'pump' })
  })

  it('turn typed text back into numbers and lists before the check', () => {
    expect(typedParams(SCHEMA, { radiusKm: '50', terms: 'a', tags: 'x, y,', strict: true })).toEqual({ radiusKm: 50, terms: 'a', tags: ['x', 'y'], strict: true })
    expect(checkForm(SCHEMA, { radiusKm: '', terms: 'a', tags: [], strict: false })).toEqual({ ok: true, params: { radiusKm: 300, terms: 'a', tags: [], strict: false } })
    expect(checkForm(SCHEMA, { radiusKm: '5', terms: 'a' })).toMatchObject({ ok: false, param: 'radiusKm' })
  })
})

describe('IntentForm', () => {

  it('opens one read for a target, and shows why values were refused until they change', () => {
    const form = new IntentForm()
    form.open(READ, { node: 'q1' })
    expect(form.state).toMatchObject({ intent: 'nearby', label: 'Nearby', target: { node: 'q1' }, values: { radiusKm: 300, terms: '' } })
    expect(form.check()).toBeUndefined()
    expect(form.state?.problem).toBe('terms is required')
    form.set('terms', 'pump')
    expect(form.state?.problem).toBeUndefined()
    expect(form.check()?.params).toEqual({ radiusKm: 300, terms: 'pump', tags: [], strict: false })
    form.refuse('Open this context in this feed first.')
    expect(form.state?.problem).toBe('Open this context in this feed first.')
    form.open({ ...READ, intent: 'other' }, 'scene')
    expect(form.state).toMatchObject({ intent: 'other', target: 'scene', values: { terms: '' } })
    form.close()
    expect(form.state).toBeUndefined()
    expect(form.check()).toBeUndefined()
  })
})
