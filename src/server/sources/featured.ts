import { FeaturedEntry, Manifest, checkParams } from '../../contract'
import { logger } from '../platform/logger'
import { builtinFeatured } from './builtin'
import { SourcesConfig } from './config'

/**
 * FeaturedContexts
 *
 * @description The contexts the request menu highlights: the operator's list from `sources.json` when it gives one,
 *              otherwise Events Graph's own. Served against the manifests viewers read, so an entry naming a context
 *              that is not served, or params its schema refuses, is left out, with one log line each.
 */

export class FeaturedContexts {

  private _reported: Set<string> = new Set()

  constructor(private _entries: FeaturedEntry[]) {}

  replace(entries: FeaturedEntry[]): void {
    this._entries = entries
    this._reported.clear()
  }

  private _leaveOut(entry: FeaturedEntry, reason: string): false {
    const key = `${entry.oracle}/${entry.context}: ${reason}`
    if (!this._reported.has(key)) {
      this._reported.add(key)
      logger.warn({ oracle: entry.oracle, context: entry.context, reason }, 'featured: entry left out')
    }
    return false
  }

  served(manifests: ReadonlyArray<Manifest>): FeaturedEntry[] {
    return this._entries.filter((entry) => {
      const context = manifests.find((m) => m.oracle.id === entry.oracle)?.contexts.find((c) => c.id === entry.context)
      if (!context) { return this._leaveOut(entry, 'no such context is served') }
      const params = checkParams(context.params, entry.params ?? {})
      return params.ok ? true : this._leaveOut(entry, params.reason)
    })
  }
}

export const featuredFor = (config: Pick<SourcesConfig, 'featured'>): FeaturedContexts => new FeaturedContexts(config.featured ?? builtinFeatured())
