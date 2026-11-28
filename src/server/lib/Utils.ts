import { v4 as uuidv4 } from "uuid"
import IEventsGraphCollectionContextResponse from "../domain/IEventsGraphCollectionContextResponse"
import IEventsGraphCollectionContextRequest from "../domain/IEventsGraphCollectionContextRequest"
import IGraphData from "../domain/IGraphData"
import IEventData from "../domain/IEventData"
import { ResponseStatus } from "../domain/IResponseMeta"

// Empty strings stand for an absent graph or event; the v1 schema allows them.
export const buildResponse = (request: IEventsGraphCollectionContextRequest, graphData?: IGraphData, eventData?: IEventData, rootNodeID?: string, id?: string, status?: ResponseStatus, progress: number = 1): IEventsGraphCollectionContextResponse => ({
  contractVersion: '1',
  id: id || uuidv4(),
  collection: request.collection || '',
  context: request.context || '',
  rootNodeID: rootNodeID || '',
  graphData: graphData || '',
  eventData: eventData || '',
  meta: {
    status: status || 'completed',
    progress,
    timeSent: Date.now().toString(),
  },
}) as IEventsGraphCollectionContextResponse

export const isStreamable = (obj: unknown): boolean => typeof (obj as { getDataStream?: unknown })?.getDataStream === 'function'

// Splits text into lines of at most `numWords` words; shorter text is returned unchanged.
export const addNewLinesToWords = (text: string, numWords: number): string => {

  const words = text.trim().split(/\s+/)
  if (words.length <= numWords) { return text }

  const lines: string[] = []
  for (let i = 0; i < words.length; i += numWords) { lines.push(words.slice(i, i + numWords).join(' ')) }
  return lines.join('\n ')
}

export const normalize = (val: number, max: number, min: number): number => Math.max(0, Math.min(1, (val - min) / (max - min)))
