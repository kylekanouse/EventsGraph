import IEventsGraphCollectionContextResponse from '../../../../../domain/IEventsGraphCollectionContextResponse'
import IEventsGraphCollectionContextRequest from '../../../../../domain/IEventsGraphCollectionContextRequest'
import IUpdateGraphDataCallback from '../../../../../domain/IUpdateGraphDataCallback'
import IFeedContext, { CloseFeed, FeedSend } from '../../../../../domain/IFeedContext'
import { constants } from '../../../../../constants'
import { Context } from '../../../Context'
import { BasicNetworkService } from '../BasicNetworkService'
import BasicNetworkLiveFeed from '../BasicNetworkLiveFeed'
import { liveEncoding } from '../liveEncoding'

class ContextBasicNetworkLive extends Context implements IFeedContext {

  protected _id: string = constants.BASICNETWORK_LIVE_CONTEXT_ID

  protected _label: string = 'BasicNetwork Live (v2)'

  protected _encoding = liveEncoding

  public isStreamable(): boolean {
    return true
  }

  public async getData(request: IEventsGraphCollectionContextRequest): Promise<IEventsGraphCollectionContextResponse> {
    return BasicNetworkService.getOperationsData(request)
  }

  public getDataStream(_request: IEventsGraphCollectionContextRequest, cb: IUpdateGraphDataCallback): void {
    cb(new Error(`${this._id} streams contract v2 messages; open it as a feed`))
  }

  public openFeed(_request: IEventsGraphCollectionContextRequest, send: FeedSend): CloseFeed {
    const feed = new BasicNetworkLiveFeed(send).start()
    return (): void => { feed.close() }
  }
}

export default new ContextBasicNetworkLive()
