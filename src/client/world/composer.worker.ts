import { ToComposer, createInlineComposerPort } from './composerPort'

const port = createInlineComposerPort()
port.onmessage = (event) => (self as unknown as { postMessage(message: unknown): void }).postMessage(event.data)
self.onmessage = (event: MessageEvent<ToComposer>) => port.postMessage(event.data)
