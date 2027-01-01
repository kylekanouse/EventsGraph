import type { Socket } from 'socket.io-client'
import type * as Server from '../client/lib/server'
import PortSocket from './PortSocket'
import { Port } from './wire'

// Takes the place of src/client/lib/server.ts in the static demo: the page's server is a worker of its own.
const socket = new PortSocket(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as Port)

export const offers: typeof Server.offers = { rooms: false, addData: false, operator: false, agents: false }

export const about: typeof Server.about = {
  text: 'The shop and its failures are invented, and so is the supply network\'s data. All of it runs in this page: nothing you do here reaches anyone else.',
  source: 'https://github.com/kylekanouse/EventsGraph',
}

export const connect: typeof Server.connect = () => socket as unknown as Socket

export const getJson: typeof Server.getJson = (path) => socket.emitWithAck('read', path)
