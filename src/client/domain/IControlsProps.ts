import { OpenFeedRequest } from '../../contract'

/**
 * IControlsProps
 *
 * @interface
 */

 export default interface IControlProps {
  onControlsUpdate: (data: OpenFeedRequest) => void
}
