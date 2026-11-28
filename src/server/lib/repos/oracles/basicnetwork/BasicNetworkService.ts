import IEventsGraphCollectionContextRequest from '../../../../domain/IEventsGraphCollectionContextRequest'
import IEventsGraphCollectionContextResponse from '../../../../domain/IEventsGraphCollectionContextResponse'
import IGraphData from '../../../../domain/IGraphData'
import IUpdateGraphDataCallback from '../../../../domain/IUpdateGraphDataCallback'
import { buildResponse } from '../../../Utils'
import { logger } from '../../../logger'

// Get dummy data from JSON
// import graphJSON from './data/mock.graph.data.json'
import IEventData from '../../../../domain/IEventData'
import { MockData } from './MockData'

/**
 * eventIntervalTime
 *
 * @type {number}
 */

const eventIntervalTime: number = 1000

/**
 * BasicNetworkService
 *
 * @namespace
 */

export namespace BasicNetworkService {

  /**
   * getOperationsData
   *
   * @param {IEventsGraphCollectionContextRequest} request
   * @returns {Promise<IEventsGraphCollectionContextResponse>}
   */

  export function getOperationsData(request: IEventsGraphCollectionContextRequest): Promise<IEventsGraphCollectionContextResponse> {

    return new Promise( async (resolve, reject) => {
      resolve( buildResponse( request, MockData.getDummyGraphData() ) )
    })
  }

  /**
   * listenToStream
   *
   * @param {IUpdateGraphDataCallback} cb
   * @param {IEventsGraphCollectionContextRequest} request
   */

   // Each stream has its own interval, so two viewers streaming this context do not stop each other's events.
   export function listenToStream(params: any | undefined, request: IEventsGraphCollectionContextRequest, cb: IUpdateGraphDataCallback) : void {

    const eventsInterval = setInterval( () => {
      cb( null, buildResponse( request, undefined, MockData.getRandomEventData() ), closeStream )
    }, eventIntervalTime )

    const closeStream = (): void => { clearInterval(eventsInterval) }

    logger.info('BasicNetwork: listenToStream')

    cb( null, buildResponse( request, MockData.getDummyGraphData() ), closeStream )
  }
}