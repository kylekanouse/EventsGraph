import { ContextRequest as IEventsGraphCollectionContextRequest } from "../../contract"

/**
 * IHUDProps
 *
 * @interface
 */

export default interface IHUDProps {
  onRequestControlsUpdate: (data: IEventsGraphCollectionContextRequest) => void
}