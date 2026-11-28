import { v4 as uuidv4 } from 'uuid'
import { ActivityV2, CONTRACT_VERSION, DeltaV2, LinkV2, Message, NodeV2, graphFromV1 } from '../../../../../contract'
import { FeedSend } from '../../../../domain/IFeedContext'
import { MockData } from './MockData'

export type LiveStep = 'request' | 'error' | 'add' | 'update' | 'remove'

const STATUSES: string[] = ['ok', 'ok', 'ok', 'degraded', 'down']

const STEPS: LiveStep[] = ['request', 'request', 'request', 'request', 'error', 'add', 'add', 'update', 'update', 'remove']

const MAX_ADDED: number = 12

/**
 * BasicNetworkLiveFeed
 *
 * @description One open feed of the basic network in contract v2: a snapshot, then deltas that add, update and
 *              remove nodes, and activities on links and nodes. Each feed has its own state, timer and seq.
 */

export default class BasicNetworkLiveFeed {

  readonly feed           : string                  = uuidv4()

  private _send           : FeedSend

  private _random         : () => number

  private _now            : () => number

  private _seq            : number                  = 0

  private _nodes          : Map<string, NodeV2>       = new Map()

  private _links          : Map<string, LinkV2>       = new Map()

  private _added          : string[]                = []

  private _next           : number                  = 1

  private _timer          : ReturnType<typeof setInterval> | undefined

  constructor(send: FeedSend, random: () => number = Math.random, now: () => number = Date.now) {
    this._send    = send
    this._random  = random
    this._now     = now
  }

  private _pick<T>(items: T[]): T { return items[Math.floor(this._random() * items.length)] }

  private _envelope() { return { contractVersion: CONTRACT_VERSION, feed: this.feed, seq: ++this._seq } }

  private _emit(message: Message): void { this._send(message) }

  private _delta(delta: DeltaV2): void { this._emit({ ...this._envelope(), type: 'delta', delta }) }

  private _activity(activity: Omit<ActivityV2, 'id' | 'at'>): void {
    this._emit({ ...this._envelope(), type: 'activity', activity: { id: `${this.feed}:${this._seq}`, at: new Date(this._now()).toISOString(), ...activity } as ActivityV2 })
  }

  private _withAttrs(node: NodeV2): NodeV2 {
    if (node.kind !== 'service') { return node }
    return { ...node, attrs: { status: this._pick(STATUSES), weight: Math.round(1 + this._random() * 9) } }
  }

  start(intervalMs: number = 1000): BasicNetworkLiveFeed {

    const graph = graphFromV1(MockData.getDummyGraphData())

    graph.nodes.forEach((node) => this._nodes.set(node.id, this._withAttrs(node)))
    graph.links.forEach((link) => this._links.set(link.source + '→' + link.target, { ...link, kind: 'calls' }))

    this._emit({ ...this._envelope(), type: 'snapshot', graph: { nodes: [...this._nodes.values()], links: [...this._links.values()] } })

    if (intervalMs > 0) { this._timer = setInterval(() => this.step(), intervalMs) }

    return this
  }

  step(kind: LiveStep = this._pick(STEPS)): void {

    switch (kind) {

      case 'request': {
        const link = this._pick([...this._links.values()])
        if (link) { this._activity({ kind: 'request', source: link.source, target: link.target, magnitude: Math.round(this._random() * 100) / 100 }) }
        break
      }

      case 'error': {
        const node = this._pick([...this._nodes.values()].filter((n) => n.kind === 'service'))
        if (node) { this._activity({ kind: 'error', node: node.id }) }
        break
      }

      case 'add': {
        if (this._added.length >= MAX_ADDED) { return this.step('remove') }
        const anchor = this._pick([...this._nodes.values()].filter((n) => n.kind === 'service' && !this._added.includes(n.id)))
        if (!anchor) { return }
        const id = `live.worker-${this._next++}`
        const node: NodeV2 = { id, label: `Worker ${this._next - 1}`, kind: 'service', desc: 'Added while streaming', attrs: { status: 'ok', weight: 2 } }
        const link: LinkV2 = { source: id, target: anchor.id, kind: 'calls' }
        this._nodes.set(id, node)
        this._links.set(id + '→' + anchor.id, link)
        this._added.push(id)
        this._delta({ upsertNodes: [node], upsertLinks: [link] })
        break
      }

      case 'update': {
        const node = this._pick([...this._nodes.values()].filter((n) => n.kind === 'service'))
        if (!node) { return }
        const updated: NodeV2 = { ...node, attrs: { ...(node.attrs || {}), status: this._pick(STATUSES), weight: Math.round(1 + this._random() * 9) } }
        this._nodes.set(node.id, updated)
        this._delta({ upsertNodes: [updated] })
        break
      }

      case 'remove': {
        const id = this._added.shift()
        if (!id) { return this.step('add') }
        this._nodes.delete(id)
        ;[...this._links.entries()].filter(([, link]) => link.source === id || link.target === id).forEach(([key]) => this._links.delete(key))
        this._delta({ removeNodes: [id] })
        break
      }
    }
  }

  close(): void {
    if (this._timer) { clearInterval(this._timer) }
    this._timer = undefined
  }
}
