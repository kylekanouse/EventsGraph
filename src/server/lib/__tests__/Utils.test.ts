import { describe, it, expect } from 'vitest'
import { addNewLinesToWords, buildResponse, isStreamable, normalize } from '../Utils'
import IEventsGraphCollectionContextRequest from '../../domain/IEventsGraphCollectionContextRequest'

describe('addNewLinesToWords', () => {
  it('returns text unchanged when word count is at or below limit', () => {
    const text = 'one two three'
    expect(addNewLinesToWords(text, 5)).toBe(text)
  })

  it('inserts newlines when word count exceeds limit', () => {
    const text = 'one two three four five six'
    const result = addNewLinesToWords(text, 3)
    expect(result).toContain('\n')
  })

  it('handles single-word text', () => {
    expect(addNewLinesToWords('hello', 3)).toBe('hello')
  })
})

// ── normalize ───────────────────────────────────────────────────────

describe('normalize', () => {
  it('scales value to 0-1 range', () => {
    expect(normalize(50, 100, 0)).toBe(0.5)
    expect(normalize(0, 100, 0)).toBe(0)
    expect(normalize(100, 100, 0)).toBe(1)
  })

  it('clamps values below min to 0', () => {
    expect(normalize(-10, 100, 0)).toBe(0)
  })

  it('clamps values above max to 1', () => {
    expect(normalize(200, 100, 0)).toBe(1)
  })

  it('handles equal min and max gracefully', () => {
    // Division by zero case — produces NaN
    const result = normalize(5, 5, 5)
    expect(result).toBeNaN()
  })
})

describe('addNewLinesToWords line breaks', () => {
  it('breaks every numWords words', () => {
    expect(addNewLinesToWords('a b c d e f g', 3)).toBe('a b c\n d e f\n g')
  })
})

describe('buildResponse', () => {
  const request: IEventsGraphCollectionContextRequest = {
    collection: 'test-collection',
    context: 'test-context',
    isStream: false,
    params: {},
  }

  it('creates a valid response envelope', () => {
    const response = buildResponse(request, { nodes: [], links: [] })
    expect(response.collection).toBe('test-collection')
    expect(response.context).toBe('test-context')
    expect(response.meta).toBeDefined()
    expect(response.meta.status).toBe('completed')
    expect(response.meta.progress).toBe(1)
    expect(response.meta.timeSent).toBeDefined()
    expect(response.id).toBeDefined()
  })

  it('uses provided id when given', () => {
    const response = buildResponse(request, undefined, undefined, undefined, 'custom-id')
    expect(response.id).toBe('custom-id')
  })

  it('handles empty request fields gracefully', () => {
    const emptyRequest = { collection: '', context: '', isStream: false, params: {} } as IEventsGraphCollectionContextRequest
    const response = buildResponse(emptyRequest)
    expect(response.collection).toBe('')
    expect(response.context).toBe('')
  })
})

describe('isStreamable', () => {
  it('returns true when object has getDataStream method', () => {
    const obj = { getDataStream: () => {} }
    expect(isStreamable(obj)).toBe(true)
  })

  it('returns false when object lacks getDataStream', () => {
    const obj = { getData: () => {} }
    expect(isStreamable(obj)).toBe(false)
  })
})
