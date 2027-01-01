import io, { Socket } from 'socket.io-client'

// What the page's server lets a viewer do beyond opening feeds. The static demo has no server, and replaces this file.
export const offers = { rooms: true, addData: true, operator: true, agents: true }

// What the page says about itself, and where its code is. A server's own page says nothing.
export const about = undefined as { text: string, source: string } | undefined

export const connect = (): Socket => io(__WS_SERVICE_URL__)

export const getJson = async (path: string): Promise<unknown> => {
  const response = await fetch(path)
  if (!response.ok) { throw new Error(`GET ${path}: ${response.status}`) }
  return response.json()
}
