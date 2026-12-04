import { describe, it, expect } from 'vitest'
import { tools } from '../../../../contract/tools'
import HandleTable from '../handles'
import Policy from '../policy'
import { catalogueBlock } from '../prompt'
import { checkToolCall } from '../validate'
import { catalogue, fakeScene } from './fixtures'

const spec = (id: string) => tools().find((s) => s.id === id) as NonNullable<ReturnType<typeof tools>[number]>

const withWrite = () => ({ ...catalogue(), actions: [...catalogue().actions, { id: 'restart', label: 'Restart', effect: 'write' as const, target: 'node' as const }] })

const check = (tool: string, args: Record<string, unknown>) => {
  const scene = fakeScene({ catalogue: withWrite })
  const handles = new HandleTable()
  const handle = handles.name({ node: 'd' })
  const offers = { ...scene, actionsOf: () => ['expand', 'restart'] }
  return checkToolCall(spec(tool), { ...args, node: handle }, handles, { catalogue: scene.catalogue(), facts: scene.facts(), exists: scene.exists, actionsOf: offers.actionsOf })
}

describe('the assistant and writes', () => {

  it('proposes a write without asking first, since the viewer agrees on its card, and never allows one for the conversation', () => {
    const policy = new Policy()
    expect(policy.decide('propose_write', 'write')).toBe('run')
    policy.record('run_read', 'always')
    expect(policy.decide('run_read', 'consequential')).toBe('run')
    expect(spec('propose_write').risk).toBe('write')
  })

  it('refuses a write through run_read and a read through propose_write, naming the right tool', () => {
    expect(check('run_read', { action: 'restart' })).toEqual({ ok: false, reason: 'restart is a write: propose it with propose_write, and the viewer decides' })
    expect(check('propose_write', { action: 'expand' })).toEqual({ ok: false, reason: 'expand is a read: call run_read' })
    expect(check('propose_write', { action: 'nope' })).toEqual({ ok: false, reason: 'no write action nope; the writes are restart' })
    expect(check('propose_write', { action: 'restart' })).toMatchObject({ ok: true, ref: { node: 'd' } })
  })

  it('lists writes apart from reads in the prompt, each with the tool that proposes it', () => {
    const block = catalogueBlock(withWrite())
    expect(block).toContain('Read actions (id: label, target): expand: Expand, on node; summary: Summary, on scene')
    expect(block).toContain('Write actions, proposed with propose_write; the viewer agrees or declines each (id: label, target): restart: Restart, on node')
  })
})
