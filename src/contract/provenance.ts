import type { NodeProvenance } from './schemas'

// Stands for the open feed's own source where a browser composes without knowing its name.
export const FEED_SOURCE: string = '_feed'

// A node's provenance with every part present, as readers use it.
export interface Provenance {
  // Every source that reports the node, in the order their values win.
  sources: string[]
  // Fewer sources report it than report its type.
  partial: boolean
  // Properties the sources disagree on beyond the type's tolerance.
  disputed: string[]
  // Named by a relation but reported by no source.
  stub: boolean
}

// The node field: only what departs from the plain case is written.
export const provenanceField = (provenance: Provenance): NodeProvenance => ({
  sources: [...new Set(provenance.sources)],
  ...(provenance.partial ? { partial: true } : {}),
  ...(provenance.disputed.length ? { disputed: [...new Set(provenance.disputed)] } : {}),
  ...(provenance.stub ? { stub: true } : {}),
})

/**
 * provenanceOf
 *
 * @description A node's provenance from its `provenance` field. A node without one is reported by `feed`, the open
 *              feed's source, alone; `FEED_SOURCE` reads as that source too.
 */

export const provenanceOf = (node: { provenance?: NodeProvenance }, feed?: string): Provenance => {
  const sources = (node.provenance?.sources ?? [FEED_SOURCE]).flatMap((source) => source === FEED_SOURCE ? (feed ? [feed] : []) : [source])
  return {
    sources: [...new Set(sources)],
    partial: node.provenance?.partial === true,
    disputed: node.provenance?.disputed ?? [],
    stub: node.provenance?.stub === true,
  }
}
