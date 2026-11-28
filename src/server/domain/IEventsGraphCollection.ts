import IEventsGraphCollectionContext from "./IEventsGraphCollectionContext"
import IEventsGraphDataService from "./IEventsGraphDataService"
import { Manifest } from "../../contract"
import IEventsGraphCollectionContextRequest from "./IEventsGraphCollectionContextRequest"
import { CloseFeed, FeedSend } from "./IFeedContext"

/**
 * IEventsGraphCollection
 *
 * @interface
 */

export default interface IEventsGraphCollection extends IEventsGraphDataService {

  /**
   * getID
   *
   * @returns {string}
   */

  getID(): string;

  /**
   * getContextIDs
   *
   * @returns {string[]}
   */

  getContextIDs(): string[];

  /**
   * getContexts
   *
   * @returns {IEventsGraphCollectionContext[]}
   */

  getContexts(): IEventsGraphCollectionContext[];

  /**
   * findContextByID
   *
   * @param id {string}
   * @returns {IEventsGraphCollectionContext | undefined}
   */

  findContextByID(id: string): IEventsGraphCollectionContext | undefined;
  getManifest(): Manifest;
  // Absent when the collection has no contract v2 contexts.
  openFeed?(request: IEventsGraphCollectionContextRequest, send: FeedSend): CloseFeed | Promise<CloseFeed>;
  isAvailable?(): boolean;
}