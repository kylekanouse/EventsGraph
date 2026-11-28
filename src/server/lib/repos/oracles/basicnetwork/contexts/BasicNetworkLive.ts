import { ContextRequest } from '../../../../../../contract'
import { CloseFeed, FeedSend } from '../../../../../domain/IFeedContext'
import { constants } from '../../../../../constants'
import { Context } from '../../../Context'
import BasicNetworkLiveFeed from '../BasicNetworkLiveFeed'
import { liveEncoding } from '../liveEncoding'

class ContextBasicNetworkLive extends Context {

  protected _id: string = constants.BASICNETWORK_LIVE_CONTEXT_ID

  protected _label: string = 'BasicNetwork Live'

  protected _encoding = liveEncoding

  public isStreamable(): boolean {
    return true
  }

  public openFeed(_request: ContextRequest, send: FeedSend): CloseFeed {
    const feed = new BasicNetworkLiveFeed(send).start()
    return (): void => { feed.close() }
  }
}

export default new ContextBasicNetworkLive()
