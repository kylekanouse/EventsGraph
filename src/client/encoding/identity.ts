import type { IdentityColour } from '../engine/render/defaultEncoding'
import { identityRole, identitySlotOf } from '../viewmodel/expression/roles'
import { DEFAULT_THEME, Theme } from '../theme'

export { identitySlotOf }

// An identity's colour from the theme, by its slot: the same value looks the same in every scene.
export const identityColour = (theme: Theme = DEFAULT_THEME): IdentityColour => (value) => theme.linear(identityRole(identitySlotOf(value)))
