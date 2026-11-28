import Oracle from './Oracle'
import { constants } from '../../../constants'
import CBasicNetworkLive from './basicnetwork/contexts/BasicNetworkLive'

/**
 * BasicNetwork
 *
 * @description Mock service network oracle
 * @type class
 */

class BasicNetwork extends Oracle {

  /**
   * Constructor
   *
   * @constructor
   */

  constructor() {
    super(constants.BASICNETWORK_COLLECTION_ID, [CBasicNetworkLive], 'Basic network')
  }
}

// EXPORT
export default new BasicNetwork()