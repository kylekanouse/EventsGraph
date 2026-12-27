import { describe, expect, it } from 'vitest'
import { inProcessOracles } from '../index'

describe('the in-process oracles', () => {

  const ids = (env: NodeJS.ProcessEnv): string[] => inProcessOracles(env).map(({ id }) => id)

  it('leave routing out unless the operator turns it on', () => {
    expect(ids({})).not.toContain('routing')
    expect(ids({ EVENTSGRAPH_ROUTING: '' })).not.toContain('routing')
    expect(ids({ EVENTSGRAPH_ROUTING_FOCUS: '3333' })).not.toContain('routing')
    expect(ids({ EVENTSGRAPH_ROUTING: 'on' }).filter((id) => id === 'routing')).toHaveLength(1)
  })
})
