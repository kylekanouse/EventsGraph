
/**
 * constants
 *
 * @description main container for application scope constants
 * @abstract
 */

export abstract class constants {

  /**
   * SEP
   *
   * @description short for SEPERATOR string value to seperate elements in string
   * @static
   * @type {string}
   */

  static readonly SEP: string = '-'

  static readonly LABEL_MAX_WORD_COUNT: number = 150

  static readonly LABEL_MAX_WORDS_BEFORE_NEW_LINE: number = 10

  static readonly DEFAULT_COLLECTION_ASSOCIATION_TYPE: string = "central"

  static readonly DEFAULT_NODE_VALUE: number = 30

  /**
   * DummyData
   */

  static readonly DUMMY_DATA_COLLECTION_ID: string = 'dummydata'

  static readonly DUMMY_DATA_BASIC_CONTEXT_ID: string = 'dummydata-basic'

  /**
   * BasicNetwork
   */

   static readonly BASICNETWORK_COLLECTION_ID: string = 'basicnetwork'

   static readonly BASICNETWORK_OPERATIONS_CONTEXT_ID: string = 'basicnetwork-operations'

   static readonly BASICNETWORK_LIVE_CONTEXT_ID: string = 'basicnetwork-live'

  /**
   * Client
   */
  static readonly CONTROLS_SUBMIT_BUTTON_TEXT: string = 'Get Graph'

  static readonly LINK_TEXT_COLOR: string = 'lightgrey'

  static readonly LINK_TEXT_HEIGHT: number = 1.5

  static readonly NODE_DEFAULT_COLOR: number = 0x00ff00

  static readonly MAIN_PLANE_COLOR: number = 0xFF0000

}