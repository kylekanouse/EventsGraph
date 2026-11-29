import { DetailsDocument, Health, Link, Node } from '../../../../contract'
import World, { Contribution, MergedEntity, Props, Value } from '../../../../compose/World'
import { Identity, Match, recordRef } from './identity'
import { AGENCIES, AGENCY_LABEL, Agency, QuakeRecord, locatorKey, locatorLabel, titleCase } from './records'

export type FeedStatus = 'loading' | 'live' | 'failed' | 'disconnected'

export interface FeedState {
  status: FeedStatus
  connected: boolean
  records: number
  lastPollAt?: number
  lastError?: string
}

export const QUAKE = 'Quake', REGION = 'Region', LOCATOR = 'Agency', FEED = 'Feed'

export const feedId = (agency: Agency): string => `${FEED}:${agency}`

// What only one viewer sees, and which entities just absorbed others, for the projection to mark.
export interface Marks {
  overlayOnly?: ReadonlySet<string>
  mergedFrom?: ReadonlyMap<string, string[]>
}

const iso = (ms: number): string => new Date(ms).toISOString()

const round = (value: number, digits: number): number => Number(value.toFixed(digits))

const defined = (props: Record<string, Value | undefined>): Props =>
  Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined)) as Props

/**
 * contributionOf
 *
 * @description What one agency says, as world facts: each report is a Quake keyed by agency and id, with the
 *              agency's values, and relations to the region EMSC names and to the centre that located it. The world
 *              groups the reports identity matched.
 */

export const contributionOf = (agency: Agency, records: ReadonlyArray<QuakeRecord>): Contribution => {

  const contribution: Contribution = { entities: [], relations: [] }

  records.forEach((record) => {
    const quake = { type: QUAKE, key: recordRef(record) }
    contribution.entities.push({
      ...quake,
      props: defined({
        id: record.id, time: iso(record.time), updated: record.updated !== undefined ? iso(record.updated) : undefined,
        lat: round(record.lat, 4), lon: round(record.lon, 4), depthKm: round(record.depthKm, 1), magnitude: round(record.magnitude, 2),
        magnitudeType: record.magnitudeType, region: record.region, place: record.place, alert: record.alert,
        tsunami: agency === 'usgs' ? record.tsunami : undefined, significance: record.significance, status: record.status, url: record.url,
      }),
    })
    if (record.region) {
      contribution.entities.push({ type: REGION, key: record.region, props: {} })
      contribution.relations.push({ type: 'inRegion', from: quake, to: { type: REGION, key: record.region } })
    }
    if (record.locator) {
      const locator = { type: LOCATOR, key: locatorKey(agency, record.locator) }
      contribution.entities.push({ ...locator, props: {} })
      contribution.relations.push({ type: 'locatedBy', from: quake, to: locator })
    }
  })

  return contribution
}

const IMPACT_HEALTH: Record<string, Health> = { green: 'ok', yellow: 'warning', orange: 'critical', red: 'critical' }

const FEED_HEALTH: Record<FeedStatus, Health> = { live: 'ok', loading: 'unknown', failed: 'critical', disconnected: 'inactive' }

const agenciesOf = (entity: MergedEntity): Agency[] => AGENCIES.filter((agency) => entity.sources.includes(agency))

const reportedBy = (agencies: Agency[]): string => agencies.map((agency) => AGENCY_LABEL[agency]).join(' + ')

const matchText = (entity: MergedEntity, identity: Identity): string | undefined => {
  const match = entity.aliases.map((alias) => identity.matches.get(alias)).find((found): found is Match => found !== undefined)
  if (!match) { return undefined }
  const how = match.method === 'eventid' ? 'EMSC EventID' : 'EventID rule, run here'
  return match.misfit === undefined ? how : `${how} (misfit ${match.misfit.toFixed(2)})`
}

const conflictText = (entity: MergedEntity): string | undefined => entity.conflicts.length
  ? entity.conflicts.map(({ property, values }) => `${property}: ${Object.entries(values).map(([source, value]) => `${AGENCY_LABEL[source as Agency] ?? source} ${value}`).join(' vs ')}`).join('; ')
  : undefined

const quakeNode = (entity: MergedEntity, identity: Identity, locators: string[], marks: Marks): Node => {
  const p = entity.props, usgs = entity.bySource.usgs, emsc = entity.bySource.emsc, agencies = agenciesOf(entity)
  const magnitude = Number(p.magnitude)
  const region = typeof p.region === 'string' ? titleCase(p.region) : undefined
  const match = matchText(entity, identity)
  const overlay = !!marks.overlayOnly && entity.aliases.every((alias) => marks.overlayOnly?.has(alias))
  return {
    id: entity.id,
    kind: QUAKE,
    label: `M${magnitude.toFixed(1)} ${region ?? p.place ?? ''}`.trim(),
    desc: `Reported by ${reportedBy(agencies)}${match ? `; matched by ${match}` : ''}.${overlay ? ' Found by your Nearby; only you see it.' : ''}`,
    attrs: defined({
      health: IMPACT_HEALTH[String(usgs?.alert)] ?? 'ok',
      magnitude, magnitudeType: p.magnitudeType, depthKm: p.depthKm, time: p.time, lat: p.lat, lon: p.lon,
      region, nearestPlace: usgs?.place, impact: typeof usgs?.alert === 'string' ? usgs.alert : (usgs ? 'none' : undefined),
      tsunami: usgs?.tsunami, significance: usgs?.significance,
      sources: reportedBy(agencies), lens: agencies.length > 1 ? 'both' : agencies[0], match, conflict: conflictText(entity),
      usgsId: usgs?.id, emscId: emsc?.id, usgsMagnitude: usgs?.magnitude, emscMagnitude: emsc?.magnitude,
      inUsgs: !!usgs, inEmsc: !!emsc, locatedBy: locators.length ? locators.join(', ') : undefined,
      overlay: overlay || undefined, mergedFrom: marks.mergedFrom?.get(entity.id)?.join('\n'),
    }),
  }
}

const feedNode = (agency: Agency, state: FeedState): Node => ({
  id: feedId(agency),
  kind: FEED,
  label: `${AGENCY_LABEL[agency]} feed`,
  desc: state.connected ? `Polling ${AGENCY_LABEL[agency]} for magnitude 2.5 and above.` : `Disconnected: none of ${AGENCY_LABEL[agency]}'s reports are in the world.`,
  attrs: defined({
    health: FEED_HEALTH[state.status], status: state.status, connected: state.connected, records: state.records,
    lastPollAt: state.lastPollAt !== undefined ? iso(state.lastPollAt) : undefined, lastError: state.lastError,
  }),
})

// The mean direction of points on a sphere, so a region spanning the antimeridian is not placed on the far side.
export const centroid = (points: ReadonlyArray<{ lat: number, lon: number }>): { lat: number, lon: number } | undefined => {
  if (!points.length) { return undefined }
  const rad = Math.PI / 180
  let x = 0, y = 0, z = 0
  points.forEach(({ lat, lon }) => {
    x += Math.cos(lat * rad) * Math.cos(lon * rad)
    y += Math.cos(lat * rad) * Math.sin(lon * rad)
    z += Math.sin(lat * rad)
  })
  if (Math.hypot(x, y, z) < 1e-9) { return undefined }
  return { lat: round(Math.atan2(z, Math.hypot(x, y)) / rad, 4), lon: round(Math.atan2(y, x) / rad, 4) }
}

/**
 * project
 *
 * @description The world as the contract's graph: quakes, regions, locating centres and one node per agency feed.
 *              A region is placed at the centroid of its quakes.
 */

export const project = (world: World, identity: Identity, feeds: Record<Agency, FeedState>, marks: Marks = {}): { nodes: Node[], links: Link[] } => {

  const relations = world.relations()
  const links: Link[] = relations.map((relation) => ({ source: relation.from, target: relation.to, kind: relation.type }))

  const related = new Map<string, number>(), locatorsOf = new Map<string, string[]>(), placesIn = new Map<string, Array<{ lat: number, lon: number }>>()
  relations.forEach((relation) => {
    related.set(relation.to, (related.get(relation.to) ?? 0) + 1)
    const from = world.entity(relation.from)?.props
    if (relation.type === 'inRegion' && typeof from?.lat === 'number' && typeof from?.lon === 'number') {
      placesIn.set(relation.to, [...(placesIn.get(relation.to) ?? []), { lat: from.lat, lon: from.lon }])
    }
    if (relation.type === 'locatedBy') { locatorsOf.set(relation.from, [...(locatorsOf.get(relation.from) ?? []), locatorLabel(relation.to.slice(LOCATOR.length + 1))]) }
  })

  const nodes: Node[] = world.entities().map((entity): Node => {
    if (entity.type === QUAKE && !entity.stub) { return quakeNode(entity, identity, locatorsOf.get(entity.id) ?? [], marks) }
    const label = entity.type === REGION ? titleCase(entity.key) : entity.type === LOCATOR ? locatorLabel(entity.key) : entity.key
    const place = entity.type === REGION ? centroid(placesIn.get(entity.id) ?? []) : undefined
    return {
      id: entity.id, kind: entity.type, label,
      attrs: defined({ health: 'ok', quakes: related.get(entity.id) ?? 0, sources: reportedBy(agenciesOf(entity)) || undefined, lat: place?.lat, lon: place?.lon }),
    }
  })

  AGENCIES.forEach((agency) => nodes.push(feedNode(agency, feeds[agency])))
  return { nodes, links }
}

const fieldsOf = (props: Props | undefined, labels: Record<string, [string, string?]>): Array<{ label: string, value: Value, unit?: string }> =>
  Object.entries(labels).flatMap(([key, [label, unit]]) => props?.[key] === undefined ? [] : [{ label, value: props[key], ...(unit ? { unit } : {}) }])

const AGENCY_FIELDS: Record<string, [string, string?]> = {
  id: ['Event id'], magnitude: ['Magnitude'], magnitudeType: ['Magnitude type'], depthKm: ['Depth', 'km'], time: ['Origin time'],
  updated: ['Last revised'], place: ['Nearest place'], region: ['Region'], alert: ['PAGER alert'], tsunami: ['Tsunami flag'],
  significance: ['Significance'], status: ['Review status'],
}

/**
 * describeEntity
 *
 * @description A details document that says what each agency reported, side by side, and how the reports were
 *              matched. Built from the world, so it costs the agencies nothing.
 */

export const describeEntity = (world: World, identity: Identity, feeds: Record<Agency, FeedState>, id: string): DetailsDocument => {

  if (id.startsWith(`${FEED}:`)) {
    const agency = id.slice(FEED.length + 1) as Agency
    const node = feeds[agency] ? feedNode(agency, feeds[agency]) : undefined
    if (!node) { throw new Error(`no feed ${id}`) }
    return { sections: [{ title: node.label as string, fields: Object.entries(node.attrs || {}).map(([label, value]) => ({ label, value })) }] }
  }

  const entity = world.entity(id)
  if (!entity) { throw new Error(`${id} is no longer in the world`) }

  if (entity.type !== QUAKE) {
    const quakes = world.relations().filter((relation) => relation.to === id).length
    return { sections: [{ title: entity.type === REGION ? 'Seismic region' : 'Locating centre', fields: [
      { label: 'Name', value: entity.type === REGION ? titleCase(entity.key) : locatorLabel(entity.key) },
      { label: 'Quakes in the world', value: quakes },
      { label: 'Named by', value: reportedBy(agenciesOf(entity)) || 'no agency' },
    ] }] }
  }

  const sections: DetailsDocument['sections'] = []
  const match = matchText(entity, identity)
  sections.push({ title: 'Merged', fields: [
    { label: 'Reported by', value: reportedBy(agenciesOf(entity)) },
    { label: 'Matched by', value: match ?? 'one agency only' },
    ...entity.conflicts.map(({ property, values }) => ({ label: `Disagree on ${property}`, value: Object.entries(values).map(([source, value]) => `${AGENCY_LABEL[source as Agency] ?? source} ${value}`).join(' vs ') })),
  ] })
  AGENCIES.forEach((agency) => {
    const props = entity.bySource[agency]
    if (props) { sections.push({ title: AGENCY_LABEL[agency], fields: fieldsOf(props, AGENCY_FIELDS) }) }
  })

  const links: Array<{ title: string, url: string }> = []
  const usgsUrl = entity.bySource.usgs?.url
  if (typeof usgsUrl === 'string' && /^https:\/\/earthquake\.usgs\.gov\//.test(usgsUrl)) { links.push({ title: 'USGS event page', url: usgsUrl }) }
  const emscId = entity.bySource.emsc?.id
  if (typeof emscId === 'string') { links.push({ title: 'EMSC event page', url: `https://www.seismicportal.eu/eventdetails.html?unid=${encodeURIComponent(emscId)}` }) }
  if (links.length) { sections.push({ title: 'At the agencies', links }) }

  return { sections }
}

