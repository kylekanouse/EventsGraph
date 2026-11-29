import { describe, it, expect } from 'vitest'
import { find } from '../find'

const reader = (nodes: Array<{ id: string, label?: string, kind?: string }>) => ({ nodes: () => nodes as never })

describe('find', () => {

  it('ranks an exact id, then an exact label, then prefixes, then anywhere', () => {
    const scene = reader([
      { id: 'svc-17', label: 'Service 17' },
      { id: 'svc-7', label: 'Service 7' },
      { id: 'db', label: 'Database' },
      { id: 'payments', label: 'My service' },
      { id: 'x', label: 'Microservices' },
    ])
    expect(find(scene, 'service 7').map((r) => r.id)).toEqual(['svc-7'])
    expect(find(scene, 'svc').map((r) => r.id)).toEqual(['svc-7', 'svc-17'])
    expect(find(scene, 'serv').map((r) => r.id)).toEqual(['svc-7', 'svc-17', 'payments', 'x'])
    expect(find(scene, '   ')).toEqual([])
    expect(find(scene, 'serv', 1)).toHaveLength(1)
  })
})
