import { LaneKind, Site, SiteHealth, SupplyWorld, coverDays, lanesOutOf } from './model'

// Hub-to-hub lanes are left out: through them every hub reaches every other, and the answer would be the whole world.
const DOWNSTREAM: LaneKind[] = ['supplies', 'ships-via', 'serves', 'replenishes']

export interface Affected {
  site: Site
  // Days the site's stock lasts at today's demand with no resupply; undefined for sites that hold no stock.
  cover?: number
}

export interface Impact {
  origin: Site
  reachable: number
  byHealth: Record<SiteHealth, number>
  // Downstream sites not ok, those running out soonest first.
  affected: Affected[]
  earliestStockOutHours?: number
  revenueAtRiskPerDay: number
}

const holdsStock = (site: Site): boolean => site.kind === 'Store' || site.kind === 'DC'

/**
 * impactOf
 *
 * @description What depends on a site: every site reachable downstream from it, how many are in trouble, how soon the
 *              first runs out, and the store revenue at risk per day.
 */

export const impactOf = (world: SupplyWorld, id: string): Impact | undefined => {
  const origin = world.sites.get(id)
  if (!origin) { return undefined }
  const seen = new Set<string>([id])
  const queue = [id]
  const reached: Site[] = []
  while (queue.length) {
    const current = queue.shift() as string
    lanesOutOf(world, current).filter((lane) => DOWNSTREAM.includes(lane.kind)).forEach((lane) => {
      if (seen.has(lane.target)) { return }
      seen.add(lane.target)
      queue.push(lane.target)
      reached.push(world.sites.get(lane.target) as Site)
    })
  }
  const byHealth: Record<SiteHealth, number> = { 'ok': 0, 'at-risk': 0, 'disrupted': 0, 'closed': 0 }
  reached.forEach((site) => { byHealth[site.health]++ })
  const affected = reached.filter((site) => site.health !== 'ok')
    .map((site): Affected => holdsStock(site) ? { site, cover: coverDays(world, site) } : { site })
    .sort((a, b) => (a.cover ?? Infinity) - (b.cover ?? Infinity) || a.site.id.localeCompare(b.site.id))
  const covers = affected.flatMap((entry) => entry.cover === undefined ? [] : [entry.cover])
  return {
    origin,
    reachable: reached.length,
    byHealth,
    affected,
    ...(covers.length ? { earliestStockOutHours: Math.min(...covers) * 24 } : {}),
    revenueAtRiskPerDay: reached.filter((site) => site.kind === 'Store').reduce((sum, site) => sum + site.revenueAtRisk, 0),
  }
}
