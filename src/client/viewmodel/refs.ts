import { linkKey } from '../../contract'

export type NodeRef = { node: string }

export type LinkRef = { link: { source: string, target: string } }

export type EntityRef = NodeRef | LinkRef

export const isNodeRef = (ref: EntityRef): ref is NodeRef => 'node' in ref

export const refKey = (ref: EntityRef): string => isNodeRef(ref) ? 'node:' + ref.node : 'link:' + linkKey(ref.link.source, ref.link.target)

export const sameRef = (a: EntityRef | undefined, b: EntityRef | undefined): boolean =>
  a === b || (!!a && !!b && refKey(a) === refKey(b))
