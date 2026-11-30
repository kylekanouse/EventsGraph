import { afterEach, describe, expect, it, vi } from 'vitest'
import { ContractMismatch, fetchOracles } from '../manifests'

const answer = (body: unknown) => vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => body }))

afterEach(() => { vi.unstubAllGlobals() })

describe('fetchOracles', () => {

  it('reads the manifests and the ontology from a server on this contract', async () => {
    answer({ contractVersion: '5', oracles: [{ contractVersion: '3', oracle: { id: 'a', label: 'A' }, contexts: [] }, { bad: true }], ontology: { version: '1.0.0', entities: [] } })
    const oracles = await fetchOracles()
    expect(oracles.manifests.map((m) => m.oracle.id)).toEqual(['a'])
    expect(oracles.ontology?.version).toBe('1.0.0')
  })

  it('refuses, saying why, a server that speaks an older contract or does not say', async () => {
    answer({ contractVersion: '3', oracles: [] })
    await expect(fetchOracles()).rejects.toThrow(/speaks contract 3; this viewer needs contract 5/)
    answer({ oracles: [] })
    await expect(fetchOracles()).rejects.toBeInstanceOf(ContractMismatch)
  })
})
