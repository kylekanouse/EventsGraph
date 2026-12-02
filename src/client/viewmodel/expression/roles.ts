import { IDENTITY_SLOTS, identitySlot } from '../../../contract'

// Every colour the viewer draws is one of these roles; a theme gives each its value. View models name roles and never
// values, so a theme can change how a meaning looks but not which meaning it is.
export const COLOUR_ROLES = [
  'semantic.error', 'semantic.warning', 'semantic.recovery', 'semantic.unknown',
  'focus',
  'ground.line', 'ground.border', 'ground.land', 'ground.grid', 'ground.surface', 'ground.boundary', 'ground.band', 'ground.drop',
  'surface.background', 'surface.panel', 'surface.divider', 'surface.disabled',
  'text.primary', 'text.secondary', 'text.disabled',
  'interface.accent',
] as const

export { IDENTITY_SLOTS }

export type IdentityRole = `identity.${number}`

export const identityRole = (slot: number): IdentityRole => `identity.${slot}`

export const IDENTITY_ROLES: IdentityRole[] = Array.from({ length: IDENTITY_SLOTS }, (_, i) => identityRole(i + 1))

export type ColourRole = typeof COLOUR_ROLES[number] | IdentityRole

// An identity's slot from its declaration or its name: the same value takes the same slot in every scene.
export const identitySlotOf = (value: unknown, declared?: number): number => identitySlot(value === undefined || value === null ? '' : String(value), IDENTITY_SLOTS, declared)
