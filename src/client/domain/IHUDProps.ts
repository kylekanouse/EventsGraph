import { ContextRequest as IEventsGraphCollectionContextRequest } from "../../contract"
import RoomClient from "../room/RoomClient"

/**
 * IHUDProps
 *
 * @interface
 */

export default interface IHUDProps {
  onRequestControlsUpdate: (data: IEventsGraphCollectionContextRequest) => void
  room?: RoomClient
  // The last request an agent made, which the request menu shows.
  selectedRequest?: IEventsGraphCollectionContextRequest
}