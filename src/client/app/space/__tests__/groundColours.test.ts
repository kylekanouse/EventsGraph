import { describe, it, expect } from 'vitest'
import { groundColours } from '../groundColours'
import { DEFAULT_THEME } from '../../../theme'
import { CompleteView } from '../../../../contract'

const colour = (role: string): string | undefined => DEFAULT_THEME.has(role) ? DEFAULT_THEME.hex(role) : undefined

describe('groundColours', () => {

  it('resolves ground roles to the theme, keeps colour values, and drops a role the theme lacks', () => {
    const view: CompleteView = {
      id: 'v', label: 'V', space: { system: 'cartesian' },
      foundation: [
        { id: 'a', label: 'A', primitive: 'bands', style: { color: 'ground.band', opacity: 0.4 } },
        { id: 'b', label: 'B', primitive: 'grid', style: { color: '#123456' } },
        { id: 'c', label: 'C', primitive: 'grid', style: { color: 'ground.nothing', opacity: 0.2 } },
      ],
    }
    expect(groundColours(view, colour).foundation?.map((entry) => entry.style)).toEqual([{ color: DEFAULT_THEME.hex('ground.band'), opacity: 0.4 }, { color: '#123456' }, { opacity: 0.2 }])
  })
})
