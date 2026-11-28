import IEventsGraphDataRepo from '../../domain/IEventsGraphDataRepo'
import IEventsGraphCollection from '../../domain/IEventsGraphCollection'
import BasicNetwork from './oracles/BasicNetwork'
import DummyData from './oracles/DummyData'
import { CloseFeed, FeedSend } from '../../domain/IFeedContext'
import { ContextRequest, Manifest } from '../../../contract'
import RemoteOracle from '../../sources/RemoteOracle'
import { logger } from '../logger'

/**
 * GraphDataRepo
 *
 * @description
 *
 * Main repository for all GraphData. Data is pulled from different Oracles
 * from various sources and translated into GraphData of Nodes, Liks, and Events
 *
 * @type class
 */

class EventsGraphDataRepo implements IEventsGraphDataRepo {

  /**
   * _repo
   *
   * @description main container for collections
   * @private
   * @type {IEventsGraphCollection[]}
   */

  private _repo: Map<string, IEventsGraphCollection>

  private _remote: Map<string, RemoteOracle> = new Map()

  /**
   * Constructor
   *
   * @constructor
   */

  constructor() {
    const entries: [string, IEventsGraphCollection][] = [
      [BasicNetwork.getID(), BasicNetwork],
      [DummyData.getID(), DummyData],
    ]

    this._repo = new Map(entries)
  }

  /**
   * _getCollectionIDfromRequest
   *
   * @param request {ContextRequest}
   * @returns {string}
   */

  protected _getCollectionIDfromRequest(request: ContextRequest): string {
    return request.collection.toLowerCase()
  }

  /**
   * getCollectionIDs()
   *
   * @type {function}
   * @returns {string[]}
   */

  public getCollectionIDs() : string[] {
    return [...this._repo.keys()]
  }

  /**
   * getCollectionContextIDs
   *
   * @param collectionID {string}
   * @returns {string[] | void[]}
   */

  public getCollectionContextIDs(collectionID: string) : string[] | void {
    return this._repo.get(collectionID)?.getContextIDs()
  }

  /**
   * findCollectionByID
   *
   * @param id {string}
   * @returns {IEventsGraphCollection | undefined}
   */

  // Remote sources whose manifest could not be read are left out.
  public getManifests(): Manifest[] {
    return [...this._repo.values()].filter((collection) => collection.isAvailable?.() !== false).map((collection) => collection.getManifest())
  }

  // An id already taken, by an in-process oracle or an earlier source, is refused.
  public registerRemote(oracle: RemoteOracle): boolean {
    if (this._repo.has(oracle.getID())) {
      logger.error({ oracle: oracle.getID() }, 'sources: id already taken, source ignored')
      return false
    }
    this._repo.set(oracle.getID(), oracle)
    this._remote.set(oracle.getID(), oracle)
    return true
  }

  public remoteOracles(): RemoteOracle[] {
    return [...this._remote.values()]
  }

  // Retries sources that were unreachable, at most once per interval, so one started after Events Graph appears.
  public async refreshUnavailable(minIntervalMs: number = 10000): Promise<void> {
    const now = Date.now()
    await Promise.all(this.remoteOracles()
      .filter((oracle) => !oracle.isAvailable() && now - oracle.lastRefreshAt >= minIntervalMs)
      .map((oracle) => oracle.refresh()))
  }

  // Throws when the collection is unknown.
  public openFeed(request: ContextRequest, send: FeedSend): CloseFeed | Promise<CloseFeed> {
    const collection = this.findCollectionByID(this._getCollectionIDfromRequest(request))
    if (!collection) { throw new Error(`Unable to find collection ${this._getCollectionIDfromRequest(request)}`) }
    return collection.openFeed(request, send)
  }

  public findCollectionByID(id: string): IEventsGraphCollection | undefined {
    return this._repo.get( id )
  }
}

// EXPORT
export default new EventsGraphDataRepo()