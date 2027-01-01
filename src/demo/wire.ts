// What the page and its worker post to each other: an event, or the answer to one that asked.
export type Wire =
  | { event: string, payload: unknown, ask?: number }
  | { answer: number, payload: unknown }

export interface Port {
  postMessage(message: Wire): void
  onmessage: ((event: { data: Wire }) => void) | null
}
