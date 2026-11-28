import { ContextRequest as IEventsGraphCollectionContextRequest } from '../../contract'

/**
 * IControlsProps
 *
 * @interface
 */

 export default interface IControlProps {
  onControlsUpdate: (data: IEventsGraphCollectionContextRequest) => void
}
