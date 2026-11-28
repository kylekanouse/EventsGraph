import { Socket } from 'socket.io-client'
import { ContextRequest as IEventsGraphCollectionContextRequest, ContextResponseV1 as IEventsGraphCollectionContextResponse, EventDataV1 as IEventData, GraphDataV1 as IGraphData, Manifest, ManifestSchema, Message, ResponseMetaV1 as IResponseMeta } from '../../contract'

type GraphDataCallback = (response: IEventsGraphCollectionContextResponse) => void

type GraphMessageCallback = (message: Message) => void

/**
 * GraphDataService
 *
 * @description Service layer that manages Socket.IO connection for graph data.
 *              Component becomes a consumer that subscribes to data updates.
 */

export default class GraphDataService {

  private _socket: Socket
  private _isStreaming: boolean = false
  private _graphDataCallback: GraphDataCallback | undefined
  private _graphStreamCallback: GraphDataCallback | undefined

  constructor(socket: Socket) {
    this._socket = socket
  }

  /**
   * onGraphData
   *
   * @description Subscribe to graph data responses
   */

  onGraphData(callback: GraphDataCallback): GraphDataService {
    this._graphDataCallback = callback
    this._socket.on("graphData", (data: IEventsGraphCollectionContextResponse) => {
      if (this._graphDataCallback) {
        this._graphDataCallback(data)
      }
    })
    return this
  }

  /**
   * onGraphStream
   *
   * @description Subscribe to graph stream responses
   */

  onGraphStream(callback: GraphDataCallback): GraphDataService {
    this._graphStreamCallback = callback
    this._socket.on("graphStream", (data: IEventsGraphCollectionContextResponse) => {
      if (this._graphStreamCallback) {
        this._graphStreamCallback(data)
      }
    })
    this._socket.off("graphStream", this._graphDataCallback as any)
    return this
  }

  /**
   * requestData
   *
   * @description Send a data request through the socket, handling stream close/open
   * @param request
   * @param onBeforeEmit callback invoked before emitting (e.g., to clear graph / show loader)
   */

  requestData(
    request: IEventsGraphCollectionContextRequest,
    onBeforeEmit: (progress: number | undefined) => void
  ): void {

    const emitEvent: string = (request.contractVersion === '2') ? 'getGraphFeed' : 'getGraphData' + ((request.isStream) ? 'Stream' : '')
    const progress: number | undefined = (request.isStream) ? 0 : undefined

    if (this._isStreaming) {
      this._socket.emit('closeStream')

      // Delay so services can stop sending events before new graph request
      setTimeout((): void => {
        onBeforeEmit(progress)
        this._socket.emit(emitEvent, JSON.stringify(request))
      }, 2000)
    } else {
      onBeforeEmit(progress)
      this._socket.emit(emitEvent, JSON.stringify(request))
    }

    this._isStreaming = request.isStream || request.contractVersion === '2'
  }

  /**
   * dispose
   *
   * @description Clean up socket listeners
   */

  onGraphMessage(callback: GraphMessageCallback): GraphDataService {
    this._socket.on("graphMessage", callback)
    return this
  }

  // Manifests that fail validation are left out.
  async fetchManifests(): Promise<Manifest[]> {
    const response = await fetch('/api/oracles')
    if (!response.ok) { throw new Error(`GET /api/oracles: ${response.status}`) }
    const body = await response.json() as { oracles?: unknown[] }
    return (body.oracles || []).flatMap((manifest) => {
      const checked = ManifestSchema.safeParse(manifest)
      return checked.success ? [checked.data] : []
    })
  }

  dispose(): void {
    this._socket.off("graphData")
    this._socket.off("graphStream")
    this._socket.off("graphMessage")
  }
}
