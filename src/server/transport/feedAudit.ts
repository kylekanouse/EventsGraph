import { OpenFeedRequest } from '../../contract'
import { logger } from '../platform/logger'
import { SessionEvent } from '../session/Session'

export interface FeedAudit {
  listen(event: SessionEvent): void
  refused(request: OpenFeedRequest, reason: string): void
}

/**
 * feedAudit
 *
 * @description One audit line per feed opened, refused and ended in a session: parameter keys, never their values.
 */

export const feedAudit = (session: string, now: () => number = Date.now): FeedAudit => {

  const opened = new Map<string, { oracle: string, context: string, at: number }>()

  return {
    listen: (event) => {
      if (event.type === 'FeedOpened') {
        opened.set(event.feed, { oracle: event.oracle, context: event.context, at: now() })
        logger.info({ audit: 'feed', session, feed: event.feed, oracle: event.oracle, context: event.context, paramKeys: Object.keys(event.params), outcome: 'opened' }, 'feed')
      } else if (event.type === 'FeedEnded') {
        const open = opened.get(event.feed)
        opened.delete(event.feed)
        logger.info({
          audit: 'feed',
          session,
          feed: event.feed,
          ...(open ? { oracle: open.oracle, context: open.context } : {}),
          outcome: event.status,
          ...(event.reason !== undefined ? { reason: event.reason } : {}),
          ...(open ? { ms: now() - open.at } : {}),
        }, 'feed')
      }
    },
    refused: (request, reason) => {
      logger.info({ audit: 'feed', session, oracle: request.oracle, context: request.context, paramKeys: Object.keys(request.params ?? {}), outcome: 'refused', reason }, 'feed')
    },
  }
}
