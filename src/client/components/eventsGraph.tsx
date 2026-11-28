import React, { useEffect, useRef } from "react"
import EventsGraphRenderer from '../lib/EventsGraph'
import IGraphData from "../../server/domain/IGraphData"
import IResponse from "../../server/domain/IEventsGraphCollectionContextResponse"
import IResponseMeta from "../../server/domain/IResponseMeta"
import IEventsGraphCollectionContextRequest from "../../server/domain/IEventsGraphCollectionContextRequest"
import IEventData from "../../server/domain/IEventData"
import GraphDataService from '../lib/GraphDataService'
import HUD from './controls/HUD'
import { parseBenchParams } from '../bench/fixtures'
import { startBenchmark } from '../bench/BenchmarkRunner'

/**
 * EventsGraph
 *
 * @param param
 * @returns
 */

const EventsGraph = ({ socket }: any) => {

  const graphRef      = useRef<HTMLDivElement | null>(null)
  const graph         = useRef<EventsGraphRenderer | null>(null)
  const dataService   = useRef<GraphDataService | null>(null)

  /**
   * requestGraphData
   *
   * @returns {void}
   */

  const requestGraphData = (request: IEventsGraphCollectionContextRequest): void => {
    dataService.current?.requestData(request, (progress: number | undefined): void => {
      graph.current?.clear().showLoader(progress)
    })
  }

  /**
   * graphDataListener
   *
   * @param {IResponse} data
   */

  const graphDataListener = (data: IResponse): void => {

    const graphData     : IGraphData | undefined    = data.graphData
    const meta          : IResponseMeta             = data.meta

    if (meta.progress) {
      graph.current?.updateProgressText(meta.progress)
    }

    if (graphData) {
      graph.current?.loadGraphData(graphData)
    }
  }

  /**
   * graphStreamDataListener
   *
   * @param {IResponse} data
   */

  const graphStreamDataListener = (data: IResponse) => {

    const graphData     : IGraphData | undefined      = data.graphData
    const eventData     : IEventData | undefined      = data.eventData
    const meta          : IResponseMeta               = data.meta

    if (meta.progress) {
      graph.current?.updateProgressText(meta.progress)
    }

    if (graphData) {
      graph.current?.updateGraphData(graphData)
    }

    if (eventData) {
      graph.current?.sendEventFromData(eventData)
    }
  }

  /**
   * loadGraph
   */

  const loadGraph = (): void => {
    if (graphRef.current && !graph.current) {
      graph.current = new EventsGraphRenderer('events-graph', graphRef.current)

      dataService.current = new GraphDataService(socket)
      dataService.current
        .onGraphData(graphDataListener)
        .onGraphStream(graphStreamDataListener)

      const benchParams = parseBenchParams(window.location.search)
      if (benchParams) {
        startBenchmark(graph.current, benchParams)
      }
    }
  }

  // Call loadGraph once component is mounted
  useEffect((): void => {
    loadGraph()
  }, [])

  return (
    <div className='events-graph-app' data-mode='scene-focus'>
      <div className="eventsgraph-graph-wrapper" >
        <HUD onRequestControlsUpdate={requestGraphData}></HUD>
        <div className="graph" ref={graphRef}></div>
      </div>
    </div>
  )
}

// Export
export default EventsGraph