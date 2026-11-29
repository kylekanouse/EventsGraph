import { Message } from '../../contract'
import Composer, { LocalSpec, LocalStatus } from './Composer'

export type ToComposer =
  | { op: 'seed', message: Message }
  | { op: 'server', message: Message }
  | { op: 'extra', id: string, label: string, message: Message }
  | { op: 'addLocal', spec: LocalSpec }
  | { op: 'local', id: string, json: unknown }
  | { op: 'remove', id: string }

export type FromComposer = { op: 'emit', message: Message } | { op: 'status', status: LocalStatus }

export interface ComposerPort {
  postMessage(message: ToComposer): void
  onmessage: ((event: { data: FromComposer }) => void) | null
  terminate?(): void
}

// The composer behind the same messages a worker takes, for where there is no worker.
export const createInlineComposerPort = (): ComposerPort => {
  const port: ComposerPort = { onmessage: null, postMessage: (message) => handle(message) }
  const composer = new Composer((message) => port.onmessage?.({ data: { op: 'emit', message } }), (status) => port.onmessage?.({ data: { op: 'status', status } }))
  const handle = (message: ToComposer): void => {
    if (message.op === 'seed') { composer.seed(message.message) }
    if (message.op === 'server') { composer.server(message.message) }
    if (message.op === 'extra') { composer.extra(message.id, message.label, message.message) }
    if (message.op === 'addLocal') { composer.addLocal(message.spec) }
    if (message.op === 'local') { composer.local(message.id, message.json) }
    if (message.op === 'remove') { composer.remove(message.id) }
  }
  return port
}
