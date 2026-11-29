import { AsInfo, AsLink, RipeNeighbour, RouteUpdate, RoutingSnapshot, pathOf, secondRingCandidates } from './routingGraph'

export type FetchLike = (url: string, init?: { method?: string, headers?: Record<string, string>, body?: string }) => Promise<{ ok: boolean, status: number, json(): Promise<unknown> }>

export interface SocketLike {
  onopen: (() => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: (() => void) | null
  onerror: ((event: unknown) => void) | null
  send(data: string): void
  close(): void
}

export type OpenSocket = (url: string) => SocketLike

// A neutral client name, as RIPEstat (`sourceapp`) and RIS Live (`client`) ask.
const CLIENT: string = 'eventsgraph'

const CAIDA_URL: string = 'https://api.asrank.caida.org/v2/graphql'

const RIPESTAT_URL: string = 'https://stat.ripe.net/data/asn-neighbours/data.json'

export const RIS_LIVE_URL: string = `wss://ris-live.ripe.net/v1/ws/?client=${CLIENT}`

const AS_FIELDS: string = 'asn asnName rank cone { numberAsns } organization { orgName } country { iso }'

const LINK_FIELDS: string = `edges { node { relationship numberPaths asn1 { ${AS_FIELDS} } } }`

const SECOND_RING_ASKED: number = 12

const NAMED_ASKED: number = 60

const MAX_BACKOFF_MS: number = 60_000

// Only digits reach a query or a subscription.
export const isAsn = (value: unknown): value is string => typeof value === 'string' && /^\d{1,10}$/.test(value)

type Raw = Record<string, unknown>

const obj = (value: unknown): Raw => (value && typeof value === 'object' ? value : {}) as Raw

const num = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) ? value : undefined

const str = (value: unknown): string | undefined => typeof value === 'string' && value !== '' ? value : undefined

export const asInfoOf = (raw: unknown): AsInfo | undefined => {
  const r = obj(raw)
  const asn = String(r.asn ?? '')
  if (!isAsn(asn)) { return undefined }
  return {
    asn,
    ...(str(r.asnName) ? { asnName: str(r.asnName) } : {}),
    ...(num(r.rank) !== undefined ? { rank: num(r.rank) } : {}),
    ...(num(obj(r.cone).numberAsns) !== undefined ? { cone: num(obj(r.cone).numberAsns) } : {}),
    ...(str(obj(r.organization).orgName) ? { org: str(obj(r.organization).orgName) } : {}),
    ...(str(obj(r.country).iso) ? { country: str(obj(r.country).iso) } : {}),
  }
}

export const asLinksOf = (raw: unknown): AsLink[] => {
  const edges = obj(raw).edges
  if (!Array.isArray(edges)) { return [] }
  return edges.flatMap((edge): AsLink[] => {
    const node = obj(obj(edge).node)
    const far = asInfoOf(node.asn1)
    const relationship = node.relationship
    if (!far || (relationship !== 'provider' && relationship !== 'peer' && relationship !== 'customer')) { return [] }
    return [{ relationship, far, ...(num(node.numberPaths) !== undefined ? { numberPaths: num(node.numberPaths) } : {}) }]
  })
}

export const ripeNeighboursOf = (raw: unknown): RipeNeighbour[] => {
  const list = obj(obj(raw).data).neighbours
  if (!Array.isArray(list)) { return [] }
  return list.flatMap((entry): RipeNeighbour[] => {
    const e = obj(entry)
    const asn = String(e.asn ?? '')
    if (!isAsn(asn)) { return [] }
    return [{
      asn,
      ...(str(e.type) ? { position: str(e.type) } : {}),
      ...(num(e.power) !== undefined ? { power: num(e.power) } : {}),
      ...(num(e.v4_peers) !== undefined ? { v4Peers: num(e.v4_peers) } : {}),
      ...(num(e.v6_peers) !== undefined ? { v6Peers: num(e.v6_peers) } : {}),
    }]
  })
}

const caida = async (fetch: FetchLike, query: string): Promise<Raw> => {
  const res = await fetch(CAIDA_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': CLIENT }, body: JSON.stringify({ query }) })
  if (!res.ok) { throw new Error(`CAIDA AS Rank answered ${res.status}`) }
  const body = obj(await res.json())
  if (Array.isArray(body.errors) && body.errors.length) { throw new Error(`CAIDA AS Rank: ${String(obj(body.errors[0]).message ?? 'query failed')}`) }
  return obj(body.data)
}

const ripestat = async (fetch: FetchLike, focus: string): Promise<RipeNeighbour[]> => {
  const res = await fetch(`${RIPESTAT_URL}?resource=AS${focus}&sourceapp=${CLIENT}`, { headers: { 'User-Agent': CLIENT } })
  if (!res.ok) { throw new Error(`RIPEstat answered ${res.status}`) }
  return ripeNeighboursOf(await res.json())
}

export interface Loaded {
  snapshot?: RoutingSnapshot
  caida: { ok: true } | { ok: false, error: string }
  ripestat: { ok: true } | { ok: false, error: string }
}

/**
 * loadRouting
 *
 * @description One refresh of the routing world around the focus network: the focus and its links from CAIDA AS
 *              Rank and its neighbours from RIPEstat, asked at once; then, in one more CAIDA query, the links of its
 *              busiest customers, customers first (CAIDA otherwise lists providers, then peers), and names for the
 *              networks only RIPEstat reported. Either source may fail alone;
 *              without CAIDA there is no world to draw.
 */

export const loadRouting = async (fetch: FetchLike, focus: string): Promise<Loaded> => {
  if (!isAsn(focus)) { throw new Error(`${focus} is not an AS number`) }
  const [first, ripe] = await Promise.allSettled([
    caida(fetch, `{ focus: asn(asn: "${focus}") { ${AS_FIELDS} } links: asnLinks(asn: "${focus}", first: 1000) { ${LINK_FIELDS} } }`),
    ripestat(fetch, focus),
  ])
  const ripestatStatus = ripe.status === 'fulfilled' ? { ok: true as const } : { ok: false as const, error: (ripe.reason as Error).message }
  if (first.status === 'rejected') { return { caida: { ok: false, error: (first.reason as Error).message }, ripestat: ripestatStatus } }

  const focusInfo = asInfoOf(first.value.focus) ?? { asn: focus }
  const links = asLinksOf(first.value.links)
  const neighbours = ripe.status === 'fulfilled' ? ripe.value : []
  const known = new Set([focus, ...links.map((link) => link.far.asn)])
  const unnamed = neighbours.filter((n) => !known.has(n.asn)).sort((a, b) => (b.power ?? 0) - (a.power ?? 0)).slice(0, NAMED_ASKED).map((n) => n.asn)
  const candidates = secondRingCandidates(links, SECOND_RING_ASKED)

  const second = new Map<string, AsLink[]>()
  const named: AsInfo[] = []
  if (candidates.length || unnamed.length) {
    try {
      const data = await caida(fetch, `{ ${[
        ...candidates.map((asn) => `l${asn}: asnLinks(asn: "${asn}", first: 50, sort: "-relationship") { ${LINK_FIELDS} }`),
        ...unnamed.map((asn) => `a${asn}: asn(asn: "${asn}") { ${AS_FIELDS} }`),
      ].join(' ')} }`)
      candidates.forEach((asn) => second.set(asn, asLinksOf(data[`l${asn}`])))
      unnamed.forEach((asn) => { const info = asInfoOf(data[`a${asn}`]); if (info) { named.push(info) } })
    } catch (err) {
      return { snapshot: { focus: focusInfo, links, ripestat: neighbours, named, second }, caida: { ok: false, error: (err as Error).message }, ripestat: ripestatStatus }
    }
  }
  return { snapshot: { focus: focusInfo, links, ripestat: neighbours, named, second }, caida: { ok: true }, ripestat: ripestatStatus }
}

export const routeUpdateOf = (raw: unknown, now: number): RouteUpdate | undefined => {
  const message = obj(raw)
  if (message.type !== 'ris_message') { return undefined }
  const data = obj(message.data)
  if (data.type !== 'UPDATE') { return undefined }
  const announcements = Array.isArray(data.announcements) ? data.announcements : []
  const announced = announcements.reduce((sum: number, a) => sum + (Array.isArray(obj(a).prefixes) ? (obj(a).prefixes as unknown[]).length : 0), 0)
  const withdrawn = Array.isArray(data.withdrawals) ? data.withdrawals.length : 0
  const seconds = num(data.timestamp)
  const peer = String(data.peer_asn ?? '')
  return { at: seconds !== undefined ? Math.round(seconds * 1000) : now, path: pathOf(data.path), announced, withdrawn, ...(isAsn(peer) ? { peer } : {}) }
}

export interface RisState {
  status: 'connecting' | 'live' | 'failed'
  error?: string
}

/**
 * risLive
 *
 * @description RIS Live updates whose AS path includes the focus network, from every collector, reconnected with
 *              growing pauses when the socket closes.
 */

export const risLive = (open: OpenSocket, focus: string, onUpdate: (update: RouteUpdate) => void, onState: (state: RisState) => void, now: () => number = Date.now): () => void => {
  let stopped = false, socket: SocketLike | undefined, backoff = 1000, timer: ReturnType<typeof setTimeout> | undefined
  const connect = (): void => {
    if (stopped) { return }
    onState({ status: 'connecting' })
    try { socket = open(RIS_LIVE_URL) } catch (err) { onState({ status: 'failed', error: (err as Error).message }); retry(); return }
    socket.onopen = () => {
      backoff = 1000
      onState({ status: 'live' })
      socket?.send(JSON.stringify({ type: 'ris_subscribe', data: { path: focus, type: 'UPDATE' } }))
    }
    socket.onmessage = (event) => {
      try {
        const update = routeUpdateOf(JSON.parse(String(event.data)), now())
        if (update) { onUpdate(update) }
      } catch {
        onState({ status: 'live', error: 'a message was not JSON' })
      }
    }
    socket.onerror = () => onState({ status: 'failed', error: 'the RIS Live socket failed' })
    socket.onclose = () => retry()
  }
  const retry = (): void => {
    if (stopped) { return }
    timer = setTimeout(connect, backoff)
    backoff = Math.min(MAX_BACKOFF_MS, backoff * 2)
  }
  connect()
  return () => {
    stopped = true
    clearTimeout(timer)
    if (socket) { socket.onclose = null; socket.close() }
  }
}
