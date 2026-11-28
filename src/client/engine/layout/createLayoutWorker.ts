import LayoutWorker from './layout.worker?worker'
import { LayoutPort } from './layoutProtocol'
import { createInlineLayoutPort } from './LayoutClient'

export const createLayoutWorker = (): LayoutPort => {
  if (typeof Worker === 'undefined') { return createInlineLayoutPort() }
  return new LayoutWorker() as unknown as LayoutPort
}
