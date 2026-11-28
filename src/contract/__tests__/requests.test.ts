import { describe, it, expect } from 'vitest'
import { OpenFeedRequestSchema } from '..'

const parse = (value: unknown) => OpenFeedRequestSchema.safeParse(value)

describe('OpenFeedRequestSchema', () => {

  it('takes an oracle, a context and params', () => {
    const result = parse({ oracle: 'dummydata', context: 'dummydata-basic', params: { variant: 'basic' } })
    expect(result.success && result.data).toEqual({ oracle: 'dummydata', context: 'dummydata-basic', params: { variant: 'basic' } })
  })

  it('defaults params to an empty object', () => {
    const result = parse({ oracle: 'o', context: 'c' })
    expect(result.success && result.data.params).toEqual({})
  })

  it.each([
    ['a missing oracle', { context: 'c' }],
    ['an empty oracle', { oracle: '', context: 'c' }],
    ['a missing context', { oracle: 'o' }],
    ['an oracle over 100 characters', { oracle: 'a'.repeat(101), context: 'c' }],
    ['a context over 100 characters', { oracle: 'o', context: 'a'.repeat(101) }],
    ['params that are not an object', { oracle: 'o', context: 'c', params: 'x' }],
    ['a null oracle', { oracle: null, context: 'c' }],
    ['a numeric oracle', { oracle: 1, context: 'c' }],
  ])('refuses %s', (_name, value) => {
    expect(parse(value).success).toBe(false)
  })

  it.each(['collection', 'isStream', 'requestId', 'contractVersion'])('refuses the retired field %s', (field) => {
    expect(parse({ oracle: 'o', context: 'c', [field]: 'x' }).success).toBe(false)
  })
})
