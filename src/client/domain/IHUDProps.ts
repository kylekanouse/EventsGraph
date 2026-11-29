import { OpenFeedRequest } from "../../contract"
import RoomClient from "../room/RoomClient"
import { Viewer } from "../app/Viewer"

/**
 * IHUDProps
 *
 * @interface
 */

export default interface IHUDProps {
  onRequestControlsUpdate: (data: OpenFeedRequest) => void
  room?: RoomClient
  // The last request an agent made, which the request menu shows.
  selectedRequest?: OpenFeedRequest
  viewer?: Viewer
}