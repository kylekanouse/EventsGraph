import {
  ChangeSet, DeltaResult, FeedPosition, Id, NodeState, Rgb, SceneDelta, SceneEncoding, SceneLink, SceneNode, SceneSnapshot,
  emptyChangeSet, linkKey,
} from './SceneRenderer'
import { kindsOf, validateDelta } from '../../../contract'

export type Slot = number

export type Encoder = Pick<SceneEncoding, 'node' | 'link'>

export interface ForceChanges {
  nodes: Slot[]
  links: Slot[]
}

export interface StoredNode extends SceneNode {
  slot: Slot
}

export interface StoredLink extends SceneLink {
  key: Id
  slot: Slot
  sourceSlot: Slot
  targetSlot: Slot
}

// Slot-level view of one apply, for consumers that work in slots (layout, layers). Removals come before additions,
// so a slot freed and reused in the same apply is seen in that order.
export interface SlotChanges {
  removedLinks: Slot[]
  removedNodes: Slot[]
  addedNodes: Slot[]
  updatedNodes: Slot[]
  addedLinks: Slot[]
  updatedLinks: Slot[]
}

export interface Applied {
  changes: ChangeSet
  slots: SlotChanges
}

export const OUTLINE_STYLES = { single: 1, double: 2, dashed: 3 } as const

// Relation types drawn side by side on one link; further ones are named in the panel only.
export const MAX_STRANDS: number = 4

export const NODE_LIVE: number = 1,
             NODE_ICON: number = 2

export const BAND_POSITIONS: number = 4

const MARK_LEVELS: number = 63

// Six bits a channel, so a mark survives interpolation across the quad as an exact integer.
export const packMark = (rgb: Rgb): number => {
  const q = (c: number): number => Math.round(Math.max(0, Math.min(1, c)) * MARK_LEVELS)
  return 1 + q(rgb[0]) * 4096 + q(rgb[1]) * 64 + q(rgb[2])
}

export const unpackMark = (packed: number): Rgb | undefined => {
  if (!packed) { return undefined }
  const v = packed - 1
  return [Math.floor(v / 4096) / MARK_LEVELS, (Math.floor(v / 64) % 64) / MARK_LEVELS, (v % 64) / MARK_LEVELS]
}

const emptySlotChanges = (): SlotChanges => ({
  removedLinks: [], removedNodes: [], addedNodes: [], updatedNodes: [], addedLinks: [], updatedLinks: [],
})

const stateCodes: NodeState[] = ['default', 'active', 'dimmed', 'hidden']

export const stateCode = (state: NodeState): number => stateCodes.indexOf(state)

export const stateFromCode = (code: number): NodeState => stateCodes[code] || 'default'

const grow = <T extends Float32Array | Uint32Array | Uint8Array>(array: T, length: number, fill?: number): T => {
  const next = new (array.constructor as new (n: number) => T)(length)
  if (fill !== undefined) { next.fill(fill) }
  next.set(array)
  return next
}

const same = (a: number, b: number): boolean => a === b || (Number.isNaN(a) && Number.isNaN(b))

/**
 * SceneStore
 *
 * @description Id-keyed model of what is drawn, in slots backed by typed arrays
 */

export default class SceneStore {

  version             : number                          = 0

  nodeCapacity        : number

  linkCapacity        : number

  nodeHighWater       : number                          = 0

  linkHighWater       : number                          = 0

  nodeSize            : Float32Array

  nodeColor           : Float32Array

  nodeState           : Uint8Array

  nodeFlags           : Uint8Array

  // NaN where the encoding leaves the layout's default.
  nodeCharge          : Float32Array

  linkDistance        : Float32Array

  // rgb and style per node: 0 none, 1 single, 2 double, 3 dashed.
  nodeOutline         : Float32Array

  nodeEmphasis        : Float32Array

  // Per node, BAND_POSITIONS packed marks (0 empty), and whether the core is unfilled.
  nodeBand            : Float32Array

  nodeHollow          : Uint8Array

  linkSource          : Uint32Array

  linkTarget          : Uint32Array

  linkColor           : Float32Array

  linkLive            : Uint8Array

  linkHidden          : Uint8Array

  linkStrands         : Uint8Array

  // rgb per strand, MAX_STRANDS per link.
  linkStrandColor     : Float32Array

  // One bit per strand.
  linkStrandHidden    : Uint8Array
  linkStrandAlpha     : Float32Array

  // The most strands any link has had, so the link layer reserves no more segments than needed.
  strandStride        : number                          = 1

  private _encoder    : Encoder

  private _nodeIndex  : Map<Id, Slot>                   = new Map()

  private _linkIndex  : Map<Id, Slot>                   = new Map()

  private _nodeAt     : Array<StoredNode | undefined>   = []

  private _linkAt     : Array<StoredLink | undefined>   = []

  private _adjacency  : Map<Slot, Map<Slot, number>>    = new Map()

  private _nodeLinks  : Map<Slot, Set<Slot>>            = new Map()

  private _freeNodes  : Slot[]                          = []

  private _freeLinks  : Slot[]                          = []

  private _lastSeq    : Map<string, number>             = new Map()

  constructor(encoder: Encoder, initialCapacity: number = 64) {

    this._encoder     = encoder
    this.nodeCapacity = initialCapacity
    this.linkCapacity = initialCapacity

    this.nodeSize     = new Float32Array(initialCapacity)
    this.nodeColor    = new Float32Array(initialCapacity * 3)
    this.nodeState    = new Uint8Array(initialCapacity)
    this.nodeFlags    = new Uint8Array(initialCapacity)
    this.nodeCharge   = new Float32Array(initialCapacity).fill(NaN)
    this.linkDistance = new Float32Array(initialCapacity).fill(NaN)
    this.nodeOutline  = new Float32Array(initialCapacity * 4)
    this.nodeEmphasis = new Float32Array(initialCapacity)
    this.nodeBand     = new Float32Array(initialCapacity * BAND_POSITIONS)
    this.nodeHollow   = new Uint8Array(initialCapacity)
    this.linkSource   = new Uint32Array(initialCapacity)
    this.linkTarget   = new Uint32Array(initialCapacity)
    this.linkColor    = new Float32Array(initialCapacity * 3)
    this.linkLive     = new Uint8Array(initialCapacity)
    this.linkHidden   = new Uint8Array(initialCapacity)
    this.linkStrands  = new Uint8Array(initialCapacity)
    this.linkStrandColor = new Float32Array(initialCapacity * MAX_STRANDS * 3)
    this.linkStrandHidden = new Uint8Array(initialCapacity)
    this.linkStrandAlpha = new Float32Array(initialCapacity * MAX_STRANDS).fill(1)
  }

  get size(): number { return this._nodeIndex.size }

  get linkCount(): number { return this._linkIndex.size }

  /**
   * ########################################################## PRIVATE
   */

  private _takeNodeSlot(): Slot {

    const free = this._freeNodes.pop()
    if (free !== undefined) { return free }

    if (this.nodeHighWater === this.nodeCapacity) {
      this.nodeCapacity *= 2
      this.nodeSize   = grow(this.nodeSize, this.nodeCapacity)
      this.nodeColor  = grow(this.nodeColor, this.nodeCapacity * 3)
      this.nodeState  = grow(this.nodeState, this.nodeCapacity)
      this.nodeFlags  = grow(this.nodeFlags, this.nodeCapacity)
      this.nodeCharge = grow(this.nodeCharge, this.nodeCapacity, NaN)
      this.nodeOutline = grow(this.nodeOutline, this.nodeCapacity * 4)
      this.nodeEmphasis = grow(this.nodeEmphasis, this.nodeCapacity)
      this.nodeBand = grow(this.nodeBand, this.nodeCapacity * BAND_POSITIONS)
      this.nodeHollow = grow(this.nodeHollow, this.nodeCapacity)
    }

    return this.nodeHighWater++
  }

  private _takeLinkSlot(): Slot {

    const free = this._freeLinks.pop()
    if (free !== undefined) { return free }

    if (this.linkHighWater === this.linkCapacity) {
      this.linkCapacity *= 2
      this.linkSource = grow(this.linkSource, this.linkCapacity)
      this.linkTarget = grow(this.linkTarget, this.linkCapacity)
      this.linkColor  = grow(this.linkColor, this.linkCapacity * 3)
      this.linkLive   = grow(this.linkLive, this.linkCapacity)
      this.linkHidden = grow(this.linkHidden, this.linkCapacity)
      this.linkDistance = grow(this.linkDistance, this.linkCapacity, NaN)
      this.linkStrands = grow(this.linkStrands, this.linkCapacity)
      this.linkStrandColor = grow(this.linkStrandColor, this.linkCapacity * MAX_STRANDS * 3)
      this.linkStrandHidden = grow(this.linkStrandHidden, this.linkCapacity)
      this.linkStrandAlpha = grow(this.linkStrandAlpha, this.linkCapacity * MAX_STRANDS, 1)
    }

    return this.linkHighWater++
  }

  private _encodeNode(record: StoredNode): void {

    const encoding = this._encoder.node(record),
          slot = record.slot

    this.nodeSize[slot] = encoding.size
    this.nodeColor.set(encoding.color, slot * 3)
    this.nodeFlags[slot] = NODE_LIVE | (encoding.icon ? NODE_ICON : 0)
    this.nodeCharge[slot] = encoding.charge ?? NaN
    const outline = encoding.outline
    if (outline) {
      this.nodeOutline.set(outline.color, slot * 4)
      this.nodeOutline[slot * 4 + 3] = OUTLINE_STYLES[outline.style]
    } else {
      this.nodeOutline.fill(0, slot * 4, slot * 4 + 4)
    }
    this.nodeEmphasis[slot] = encoding.emphasis ?? 0
    for (let i = 0; i < BAND_POSITIONS; i++) {
      const mark = encoding.band?.[i]
      this.nodeBand[slot * BAND_POSITIONS + i] = mark ? packMark(mark) : 0
    }
    this.nodeHollow[slot] = encoding.coreOutline === 'unfilled' ? 1 : 0
  }

  // The shortest rest length among the strands wins, as the strongest relation should.
  private _encodeLink(record: StoredLink): void {
    const slot = record.slot,
          kinds = kindsOf(record).slice(0, MAX_STRANDS),
          encodings = kinds.length > 1 ? kinds.map((kind, i) => i === 0 ? this._encoder.link(record) : this._encoder.link({ ...record, kind })) : [this._encoder.link(record)]
    this.linkColor.set(encodings[0].color, slot * 3)
    encodings.forEach((encoding, i) => this.linkStrandColor.set(encoding.color, (slot * MAX_STRANDS + i) * 3))
    const distances = encodings.flatMap((encoding) => encoding.distance === undefined ? [] : [encoding.distance])
    this.linkDistance[slot] = distances.length ? Math.min(...distances) : NaN
    this.linkStrands[slot] = encodings.length
    this.strandStride = Math.max(this.strandStride, encodings.length)
  }

  private _stale(position: FeedPosition): boolean {
    if (position.feed === undefined || position.seq === undefined) { return false }
    const last = this._lastSeq.get(position.feed)
    return last !== undefined && position.seq <= last
  }

  private _advance(position: FeedPosition): void {
    if (position.feed !== undefined && position.seq !== undefined) { this._lastSeq.set(position.feed, position.seq) }
  }

  private _upsertNode(node: SceneNode, applied: Applied): void {

    const existing = this._nodeIndex.get(node.id)

    if (existing !== undefined) {
      const record: StoredNode = { ...node, slot: existing }
      this._nodeAt[existing] = record
      this._encodeNode(record)
      if (!applied.changes.addedNodes.includes(node.id)) {
        applied.changes.updatedNodes.push(node.id)
        applied.slots.updatedNodes.push(existing)
      }
      return
    }

    const slot = this._takeNodeSlot(),
          record: StoredNode = { ...node, slot }

    this._nodeIndex.set(node.id, slot)
    this._nodeAt[slot] = record
    this.nodeState[slot] = 0
    this._encodeNode(record)

    applied.changes.addedNodes.push(node.id)
    applied.slots.addedNodes.push(slot)
  }

  private _adjust(a: Slot, b: Slot, by: number): void {

    for (const [from, to] of [[a, b], [b, a]]) {
      let counts = this._adjacency.get(from)
      if (!counts) { counts = new Map(); this._adjacency.set(from, counts) }
      const next = (counts.get(to) || 0) + by
      if (next > 0) { counts.set(to, next) } else { counts.delete(to) }
      if (!counts.size) { this._adjacency.delete(from) }
      if (a === b) { break }
    }
  }

  private _upsertLink(link: SceneLink, applied: Applied): void {

    const key = linkKey(link.source, link.target),
          existing = this._linkIndex.get(key)

    if (existing !== undefined) {
      const previous = this._linkAt[existing] as StoredLink,
            record: StoredLink = { ...link, key, slot: existing, sourceSlot: previous.sourceSlot, targetSlot: previous.targetSlot }
      this._linkAt[existing] = record
      this._encodeLink(record)
      if (!applied.changes.addedLinks.includes(key)) {
        applied.changes.updatedLinks.push(key)
        applied.slots.updatedLinks.push(existing)
      }
      return
    }

    const sourceSlot = this._nodeIndex.get(link.source) as Slot,
          targetSlot = this._nodeIndex.get(link.target) as Slot,
          slot = this._takeLinkSlot(),
          record: StoredLink = { ...link, key, slot, sourceSlot, targetSlot }

    this._linkIndex.set(key, slot)
    this._linkAt[slot] = record
    this.linkSource[slot] = sourceSlot
    this.linkTarget[slot] = targetSlot
    this.linkLive[slot] = 1
    this.linkHidden[slot] = 0
    this.linkStrandHidden[slot] = 0
    this.linkStrandAlpha.fill(1, slot * MAX_STRANDS, (slot + 1) * MAX_STRANDS)
    this._encodeLink(record)

    this._adjust(sourceSlot, targetSlot, 1)
    this._linksOf(sourceSlot).add(slot)
    this._linksOf(targetSlot).add(slot)

    applied.changes.addedLinks.push(key)
    applied.slots.addedLinks.push(slot)
  }

  private _linksOf(slot: Slot): Set<Slot> {
    let links = this._nodeLinks.get(slot)
    if (!links) { links = new Set(); this._nodeLinks.set(slot, links) }
    return links
  }

  private _removeLink(key: Id, applied: Applied): void {

    const slot = this._linkIndex.get(key)
    if (slot === undefined) { return }

    const record = this._linkAt[slot] as StoredLink

    this._linkIndex.delete(key)
    this._linkAt[slot] = undefined
    this.linkLive[slot] = 0
    this._freeLinks.push(slot)

    this._adjust(record.sourceSlot, record.targetSlot, -1)
    this._nodeLinks.get(record.sourceSlot)?.delete(slot)
    this._nodeLinks.get(record.targetSlot)?.delete(slot)

    applied.changes.removedLinks.push(key)
    applied.slots.removedLinks.push(slot)
  }

  private _removeNode(id: Id, applied: Applied): void {

    const slot = this._nodeIndex.get(id)
    if (slot === undefined) { return }

    ;[...(this._nodeLinks.get(slot) || [])].forEach((linkSlot: Slot): void => {
      const link = this._linkAt[linkSlot]
      if (link) { this._removeLink(link.key, applied) }
    })

    this._nodeLinks.delete(slot)
    this._adjacency.delete(slot)
    this._nodeIndex.delete(id)
    this._nodeAt[slot] = undefined
    this.nodeFlags[slot] = 0
    this.nodeOutline.fill(0, slot * 4, slot * 4 + 4)
    this.nodeEmphasis[slot] = 0
    this.nodeBand.fill(0, slot * BAND_POSITIONS, (slot + 1) * BAND_POSITIONS)
    this.nodeHollow[slot] = 0
    this.nodeState[slot] = 0
    this._freeNodes.push(slot)

    applied.changes.removedNodes.push(id)
    applied.slots.removedNodes.push(slot)
  }

  private _applied(): Applied { return { changes: emptyChangeSet(), slots: emptySlotChanges() } }

  /**
   * ########################################################## PUBLIC
   */

  // Undefined when the snapshot is stale for its feed.
  applySnapshot(snapshot: SceneSnapshot): Applied | undefined {

    if (this._stale(snapshot)) { return undefined }
    this._advance(snapshot)

    const applied = this._applied(),
          ids = new Set<Id>(snapshot.nodes.map((node: SceneNode) => node.id)),
          keys = new Set<Id>()

    snapshot.links.forEach((link: SceneLink): void => {
      if (ids.has(link.source) && ids.has(link.target)) { keys.add(linkKey(link.source, link.target)) }
    })

    ;[...this._linkIndex.keys()].forEach((key: Id): void => { if (!keys.has(key)) { this._removeLink(key, applied) } })
    ;[...this._nodeIndex.keys()].forEach((id: Id): void => { if (!ids.has(id)) { this._removeNode(id, applied) } })

    snapshot.nodes.forEach((node: SceneNode): void => { this._upsertNode(node, applied) })

    snapshot.links.forEach((link: SceneLink): void => {
      if (keys.has(linkKey(link.source, link.target))) { this._upsertLink(link, applied) }
    })

    this.version++

    return applied
  }

  // Validates the whole delta before changing anything, so a rejected delta leaves the store untouched.
  applyDelta(delta: SceneDelta): DeltaResult & { slots?: SlotChanges } {

    if (this._stale(delta)) {
      return { ok: false, reason: `stale delta: seq ${delta.seq} is not after ${this._lastSeq.get(delta.feed as string)} on feed ${delta.feed}` }
    }

    const reason = validateDelta(delta, (id: Id): boolean => this._nodeIndex.has(id))
    if (reason) { return { ok: false, reason } }

    this._advance(delta)

    const applied = this._applied()

    ;(delta.removeLinks || []).forEach(({ source, target }): void => { this._removeLink(linkKey(source, target), applied) })
    ;(delta.removeNodes || []).forEach((id: Id): void => { this._removeNode(id, applied) })
    ;(delta.upsertNodes || []).forEach((node: SceneNode): void => { this._upsertNode(node, applied) })
    ;(delta.upsertLinks || []).forEach((link: SceneLink): void => { this._upsertLink(link, applied) })

    this.version++

    return { ok: true, changes: applied.changes, slots: applied.slots }
  }

  clear(): Applied {
    this._lastSeq.clear()
    return this.applySnapshot({ nodes: [], links: [] }) as Applied
  }

  // Re-encodes every node and link; returns the slots whose layout forces changed.
  setEncoder(encoder: Encoder): ForceChanges {

    this._encoder = encoder

    const changed: ForceChanges = { nodes: [], links: [] }

    this._nodeIndex.forEach((slot: Slot): void => {
      const before = this.nodeCharge[slot]
      this._encodeNode(this._nodeAt[slot] as StoredNode)
      if (!same(before, this.nodeCharge[slot])) { changed.nodes.push(slot) }
    })

    this._linkIndex.forEach((slot: Slot): void => {
      const before = this.linkDistance[slot]
      this._encodeLink(this._linkAt[slot] as StoredLink)
      if (!same(before, this.linkDistance[slot])) { changed.links.push(slot) }
    })

    return changed
  }

  charge(slot: Slot): number | undefined {
    const value = this.nodeCharge[slot]
    return Number.isNaN(value) ? undefined : value
  }

  distance(slot: Slot): number | undefined {
    const value = this.linkDistance[slot]
    return Number.isNaN(value) ? undefined : value
  }

  slotOf(id: Id): Slot | undefined { return this._nodeIndex.get(id) }

  linkSlotOf(key: Id): Slot | undefined { return this._linkIndex.get(key) }

  nodeAt(slot: Slot): StoredNode | undefined { return this._nodeAt[slot] }

  linkAt(slot: Slot): StoredLink | undefined { return this._linkAt[slot] }

  node(id: Id): StoredNode | undefined {
    const slot = this._nodeIndex.get(id)
    return (slot === undefined) ? undefined : this._nodeAt[slot]
  }

  link(key: Id): StoredLink | undefined {
    const slot = this._linkIndex.get(key)
    return (slot === undefined) ? undefined : this._linkAt[slot]
  }

  ids(): IterableIterator<Id> { return this._nodeIndex.keys() }

  *linkSlots(): Iterable<Slot> { yield* this._linkIndex.values() }

  linkSlotsOf(slot: Slot): Iterable<Slot> { return this._nodeLinks.get(slot) || [] }

  neighbourSlots(slot: Slot): Iterable<Slot> { return this._adjacency.get(slot)?.keys() || [] }

  *neighbours(id: Id): Iterable<Id> {
    const slot = this._nodeIndex.get(id)
    if (slot === undefined) { return }
    for (const other of this.neighbourSlots(slot)) {
      const node = this._nodeAt[other]
      if (node) { yield node.id }
    }
  }

  setState(id: Id, state: NodeState): Slot | undefined {
    const slot = this._nodeIndex.get(id)
    if (slot !== undefined) { this.nodeState[slot] = stateCode(state) }
    return slot
  }

  state(slot: Slot): NodeState { return stateFromCode(this.nodeState[slot]) }

  // One flag for the whole link, or one per relation type in the link's order: the link is hidden when all are.
  // True when anything changed.
  setLinkHidden(key: Id, hidden: boolean | ReadonlyArray<boolean>): boolean {
    const slot = this._linkIndex.get(key)
    if (slot === undefined) { return false }
    const flags = typeof hidden === 'boolean' ? [hidden] : hidden,
          whole = flags.length > 0 && flags.every(Boolean) ? 1 : 0,
          mask = typeof hidden === 'boolean' ? 0 : flags.slice(0, MAX_STRANDS).reduce((bits, flag, i) => flag ? bits | (1 << i) : bits, 0)
    if (this.linkHidden[slot] === whole && this.linkStrandHidden[slot] === mask) { return false }
    this.linkHidden[slot] = whole
    this.linkStrandHidden[slot] = mask
    return true
  }

  // One opacity for the whole link, or one per relation type in the link's order, each 0 to 1. True when anything
  // changed.
  setLinkOpacity(key: Id, opacity: number | ReadonlyArray<number>): boolean {
    const slot = this._linkIndex.get(key)
    if (slot === undefined) { return false }
    const values = typeof opacity === 'number' ? new Array<number>(MAX_STRANDS).fill(opacity) : opacity
    let changed = false
    for (let i = 0; i < MAX_STRANDS; i++) {
      const value = Math.max(0, Math.min(1, values[i] ?? 1)), at = slot * MAX_STRANDS + i
      if (this.linkStrandAlpha[at] !== value) { this.linkStrandAlpha[at] = value; changed = true }
    }
    return changed
  }

  isLive(slot: Slot): boolean { return (this.nodeFlags[slot] & NODE_LIVE) !== 0 }
}
