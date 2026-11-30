import { Socket } from 'socket.io'
import { ASSISTANT_EVENTS, AssistantAnswer, AssistantCancelSchema, AssistantModelCallSchema, MAX_MODEL_REQUEST_BYTES } from '../../contract/assistant'
import ModelProxy from './ModelProxy'

const reply = <T>(ack: unknown, answer: T): void => { if (typeof ack === 'function') { (ack as (answer: T) => void)(answer) } }

/**
 * registerAssistantHandlers
 *
 * @description The model proxy's events on one viewer connection. Without a proxy, the offer says so and model calls
 *              are refused. Viewers never send a credential: the proxy uses only the operator's.
 */

export const registerAssistantHandlers = (socket: Socket, proxy: ModelProxy | undefined): void => {

  socket.on(ASSISTANT_EVENTS.offer, (_payload: unknown, ack?: unknown): void => {
    if (!proxy) { reply(ack, { offered: false }); return }
    void proxy.offer().then((offer) => reply(ack, offer))
  })

  socket.on(ASSISTANT_EVENTS.model, (raw: unknown, ack?: unknown): void => {
    if (!proxy) { reply<AssistantAnswer>(ack, { ok: false, reason: 'this server offers no model' }); return }
    if (JSON.stringify(raw ?? null).length > MAX_MODEL_REQUEST_BYTES) { reply<AssistantAnswer>(ack, { ok: false, reason: 'the request is too large' }); return }
    const parsed = AssistantModelCallSchema.safeParse(raw)
    if (!parsed.success) { reply<AssistantAnswer>(ack, { ok: false, reason: 'Invalid request: ' + parsed.error.issues.slice(0, 3).map((issue) => `${issue.path.join('.') || 'request'} ${issue.message}`).join('; ') }); return }
    const { call } = parsed.data
    reply(ack, proxy.start(socket.id, parsed.data, (event) => socket.emit(ASSISTANT_EVENTS.chunk, { call, event })))
  })

  socket.on(ASSISTANT_EVENTS.cancel, (raw: unknown, ack?: unknown): void => {
    const parsed = AssistantCancelSchema.safeParse(raw)
    if (parsed.success) { proxy?.cancel(socket.id, parsed.data.call) }
    reply<AssistantAnswer>(ack, { ok: true })
  })

  socket.on('disconnect', () => proxy?.release(socket.id))
}
