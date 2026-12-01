import { Delta, Link, Node } from '../../../../../contract'
import { Lane, SiteHealth, Site, SupplyWorld, TIER_OF, coverDays, isTemporary, laneId } from '../domain/model'

export const SCENARIO_NODE: string = 'Scenario:clock'

// Simulated time starts here, so the same seed shows the same dates on every run.
export const SIM_EPOCH: number = Date.UTC(2026, 0, 5)

export const simTime = (world: SupplyWorld): string => new Date(SIM_EPOCH + world.simMs).toISOString()

const RISK: Record<SiteHealth, number> = { 'ok': 0, 'at-risk': 1, 'disrupted': 2, 'closed': 3 }

// A reported figure moves only when the real one has moved this far, so a site hovering near a value is not sent
// again every second.
const COVER_STEP: number = 0.5

const THROUGHPUT_STEP: number = 0.2

const round1 = (n: number): number => Math.round(n * 10) / 10

const twoFigures = (n: number): number => {
  if (n <= 0 || !Number.isFinite(n)) { return 0 }
  const unit = Math.pow(10, Math.floor(Math.log10(n)) - 1)
  return Math.round(Math.round(n / unit) * unit)
}

interface Reported {
  cover?: number
  throughput?: number
}

const holdsCover = (site: Site): boolean => site.kind === 'Store' || site.kind === 'DC' || site.kind === 'Plant'

const linkOf = (lane: Lane): Link => lane.kind === 'replenishes'
  ? { source: lane.source, target: lane.target, kind: lane.kind }
  : { source: lane.source, target: lane.target, kind: lane.kind, attrs: { mode: lane.mode, transitHours: lane.transitHours, ...(isTemporary(lane) ? { temporary: true } : {}) } }

/**
 * Projection
 *
 * @description The world as the contract sees it, and what has been published of it: each site a node with compact
 *              attrs, each lane a link, and the hidden scenario clock. Changes since the last publish come out as one
 *              delta; figures that drift by little are held back.
 */

export class Projection {

  private _nodes: Map<string, Node> = new Map()

  private _signature: Map<string, string> = new Map()

  private _links: Map<string, Link> = new Map()

  private _reported: Map<string, Reported> = new Map()

  constructor(private _world: SupplyWorld, private _storyline: string) {
    _world.sites.forEach((site) => this._publish(this._siteNode(site)))
    this._publish(this._clockNode())
    _world.lanes.forEach((lane) => this._links.set(lane.id, linkOf(lane)))
  }

  private _publish(node: Node): boolean {
    const signature = JSON.stringify(node.attrs)
    if (this._signature.get(node.id) === signature) { return false }
    this._signature.set(node.id, signature)
    this._nodes.set(node.id, node)
    return true
  }

  private _report(site: Site): Reported {
    const before = this._reported.get(site.id) ?? {}
    const next: Reported = { ...before }
    if (holdsCover(site)) {
      const cover = site.kind === 'Plant' ? site.buffer : coverDays(this._world, site)
      if (before.cover === undefined || Math.abs(cover - before.cover) >= COVER_STEP || (cover < COVER_STEP) !== (before.cover < COVER_STEP)) { next.cover = round1(cover) }
    }
    const throughput = site.throughput
    if (before.throughput === undefined || (throughput === 0) !== (before.throughput === 0)
      || Math.abs(throughput - before.throughput) > THROUGHPUT_STEP * Math.max(1, before.throughput)) { next.throughput = twoFigures(throughput) }
    this._reported.set(site.id, next)
    return next
  }

  private _siteNode(site: Site): Node {
    const reported = this._report(site)
    const attrs: Record<string, string | number | boolean> = {
      status: site.health, risk: RISK[site.health], tier: TIER_OF[site.kind], lat: site.place.lat, lon: site.place.lon,
      region: site.place.region, country: site.place.country,
    }
    if (reported.cover !== undefined) { attrs.coverDays = reported.cover }
    if (site.kind === 'Store' || site.kind === 'DC') {
      attrs.revenuePerDay = site.revenuePerDay
      attrs.revenueAtRisk = site.revenueAtRisk
    }
    if (site.kind !== 'Store') { attrs.throughput = reported.throughput ?? 0 }
    if (site.kind === 'Hub' && site.mode) { attrs.mode = site.mode }
    if (site.kind === 'RawSupplier' || site.kind === 'ComponentSupplier' || site.kind === 'Supplier') { attrs.singleSource = site.singleSource }
    return { id: site.id, kind: site.kind, label: site.name, attrs }
  }

  private _clockNode(): Node {
    return { id: SCENARIO_NODE, kind: 'Scenario', label: 'Scenario clock', attrs: { simTime: simTime(this._world), phase: this._world.phase, scenario: this._storyline, synthetic: true } }
  }

  snapshot(): { nodes: Node[], links: Link[] } {
    return { nodes: [...this._nodes.values()], links: [...this._links.values()] }
  }

  hasLink(source: string, target: string): boolean { return this._links.has(laneId(source, target)) }

  changes(): Delta | undefined {
    const upsertNodes: Node[] = []
    this._world.sites.forEach((site) => {
      const node = this._siteNode(site)
      if (this._publish(node)) { upsertNodes.push(node) }
    })
    const clock = this._clockNode()
    if (this._publish(clock)) { upsertNodes.push(clock) }
    const upsertLinks: Link[] = [], removeLinks: Array<{ source: string, target: string }> = []
    this._world.lanes.forEach((lane) => {
      if (this._links.has(lane.id)) { return }
      const link = linkOf(lane)
      this._links.set(lane.id, link)
      upsertLinks.push(link)
    })
    this._links.forEach((link, id) => {
      if (this._world.lanes.has(id)) { return }
      this._links.delete(id)
      removeLinks.push({ source: link.source, target: link.target })
    })
    if (!upsertNodes.length && !upsertLinks.length && !removeLinks.length) { return undefined }
    return {
      ...(upsertNodes.length ? { upsertNodes } : {}),
      ...(upsertLinks.length ? { upsertLinks } : {}),
      ...(removeLinks.length ? { removeLinks } : {}),
    }
  }
}
