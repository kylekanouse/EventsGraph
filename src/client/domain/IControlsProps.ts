import { ContextRequest } from '../../contract'

/**
 * IControlsProps
 *
 * @interface
 */

 export default interface IControlProps {
  onControlsUpdate: (data: ContextRequest) => void
}
