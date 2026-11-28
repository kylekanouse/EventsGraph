import IEventsGraphCollection from '../domain/IEventsGraphCollection'

/**
 * RemoteOracle
 *
 * @description An oracle in another process, configured in the sources file. Its manifest is read over the wire,
 *              so it can be unavailable, and is refreshed until it is not.
 */

export default interface RemoteOracle extends IEventsGraphCollection {
  readonly lastRefreshAt: number
  readonly lastError: string | undefined
  isAvailable(): boolean
  refresh(): Promise<boolean>
}
