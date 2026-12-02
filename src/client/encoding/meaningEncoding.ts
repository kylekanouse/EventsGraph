import { Color } from 'three'
import { Closeness, EntityType, Salience, entityType, relationType } from '../../contract'
import { ActivityInstruction, LinkInstruction, NodeInstruction, Rgb, SceneEncoding } from '../engine/scene/SceneRenderer'
import { ACTIVITY_DURATION_MS, ICON_SIZE, nodeRadius } from '../engine/render/defaultEncoding'
import { DEFAULT_LAYOUT_PARAMS } from '../engine/layout/layoutProtocol'
import Semantics, { HEALTH_LOOK } from '../viewmodel/Semantics'
import { bandRoles, outcomeRole } from '../viewmodel/expression/grammar'
import { identityRole } from '../viewmodel/expression/roles'
import { identitySlotOf } from './identity'
import { occurrenceCue } from './sound'
import { DEFAULT_THEME, Theme } from '../theme'

// A body's radius across its type's magnitude, 0 to 1. A type with no measure is plain: small, at the bottom of it.
const SIZE: [number, number] = [3, 12]

const PLAIN_SIZE: number = 4

// Larger bodies push harder, so the room around a body follows its size: a plain body keeps the layout's default.
const CHARGE_PER_RADIUS: number = DEFAULT_LAYOUT_PARAMS.charge / PLAIN_SIZE

// Rest lengths for how close a relation holds its ends.
const CLOSENESS: Record<Closeness, number> = { tight: 10, close: 40, normal: 70, loose: 130 }

const PARTICLE_RADIUS: number = 2

// Each tier's pulse: a magnitude grows it within its tier, never past the next tier's smallest (containment).
const TIER: Record<Salience, { scale: number, durationMs: number }> = {
  routine: { scale: 1, durationMs: ACTIVITY_DURATION_MS },
  notable: { scale: 1.8, durationMs: 2500 },
  major: { scale: 2.6, durationMs: 4000 },
}

const MAGNITUDE_GROWTH: number = 0.4

const HEALTH_PRIORITY = { critical: 2, warning: 1 } as const

const MAGNITUDE_PRIORITY: number = 1.5

const INACTIVE_DIM: number = 0.35

/**
 * meaningEncoding
 *
 * @description Expression from meaning alone: the grammar's cues, realised by the theme. A node's fill is its type's
 *              identity, its size its type's magnitude, its ring its health, its band who reports it when not every
 *              source does; an activity is in its node's colour unless its outcome is not ok, and as large and as
 *              lasting as its salience. No source's choices are read, so the same meaning looks the same from every
 *              source.
 */

export const meaningEncoding = (semantics: Semantics, theme: Theme = DEFAULT_THEME): SceneEncoding => {

  const scratch = new Color()
  const identity = (slot: number): Rgb => theme.linear(identityRole(slot))

  // The type's identity, or the slot of its fill property's value where curation names one.
  const fillOf = (type: EntityType | undefined, kind: string | undefined, attrs: Record<string, unknown> | undefined): Rgb => {
    const value = type?.fill !== undefined ? attrs?.[type.fill] : undefined
    if (value === undefined || value === null) { return identity(identitySlotOf(kind ?? '', type?.identity)) }
    const property = type?.properties?.find((p) => p.key === type.fill)
    return identity(identitySlotOf(`${type?.fill}=${String(value)}`, property?.slots?.[String(value)]))
  }

  return {
    node: (node): NodeInstruction => {
      const type = entityType(semantics.ontology, node.kind)
      const fill = node.color && type?.nativeColours ? (scratch.setStyle(node.color), [scratch.r, scratch.g, scratch.b] as Rgb) : fillOf(type, node.kind, node.attrs)
      const magnitude = semantics.magnitudeOf(node)
      const size = node.icon ? ICON_SIZE / 2 : magnitude !== undefined ? SIZE[0] + magnitude * (SIZE[1] - SIZE[0]) : node.val !== undefined ? nodeRadius(node.val) : PLAIN_SIZE
      const tuned = type?.layout?.charge
      const health = semantics.healthOf(node)
      const look = health ? HEALTH_LOOK[health] : undefined
      const priority = Math.max(health === 'critical' || health === 'warning' ? HEALTH_PRIORITY[health] : 0, magnitude !== undefined ? magnitude * MAGNITUDE_PRIORITY : 0)
      const facets = semantics.facetsOf(node)
      const band = bandRoles(facets, semantics.provenanceOf(node), (source) => semantics.sourceSlot(source)).map((role) => role ? theme.linear(role) : undefined)
      return {
        size,
        charge: typeof tuned === 'number' ? tuned : CHARGE_PER_RADIUS * size,
        color: health === 'inactive' ? fill.map((c) => c * INACTIVE_DIM) as Rgb : fill,
        ...(node.icon ? { icon: node.icon } : {}),
        ...(look?.role && look.ring ? { outline: { color: theme.linear(look.role), style: look.ring } } : {}),
        ...(priority > 0 ? { emphasis: priority } : {}),
        ...(band.length ? { band } : {}),
        ...(facets.some((entry) => entry.facet === 'Provisional') ? { coreOutline: 'unfilled' as const } : {}),
      }
    },
    link: (link): LinkInstruction => {
      const type = relationType(semantics.ontology, link.kind), tuned = type?.layout?.distance
      const distance = typeof tuned === 'number' ? tuned : type?.closeness ? CLOSENESS[type.closeness] : undefined
      return { color: identity(identitySlotOf(link.kind ?? '', type?.identity)), ...(distance !== undefined ? { distance } : {}) }
    },
    activity: (activity, context): ActivityInstruction => {
      const reading = semantics.occurrenceOf({ kind: activity.kind ?? '', outcome: activity.outcome, magnitude: activity.magnitude, attrs: activity.attrs }, { kind: context.kind, attrs: context.attrs as Record<string, unknown> | undefined })
      const outcome = reading.outcome, role = outcomeRole(outcome), tier = TIER[reading.salience]
      const scale = tier.scale * (1 + MAGNITUDE_GROWTH * (reading.magnitude ?? 0))
      return {
        color: role ? theme.linear(role) : context.color,
        radius: (context.onNode ? context.size : PARTICLE_RADIUS) * scale,
        durationMs: tier.durationMs,
        ...(outcome === 'error' ? { shape: 'diamond' as const } : {}),
        cue: occurrenceCue(semantics, theme, activity, context),
      }
    },
  }
}
