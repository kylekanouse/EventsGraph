import { EntityRef } from '../refs'
import type HandleTable from './handles'

export type AnswerPart =
  | { type: 'text', text: string }
  | { type: 'cite', handle: string, ref?: EntityRef, title: string, gone: boolean }

// Models write markdown even when asked not to; the panel shows plain text, so emphasis and heading marks go and list
// markers become bullets. Some local model builds also leak control tokens such as <channel|>.
export const plain = (text: string): string => text
  .replace(/<\|[A-Za-z_]{1,30}\|>|<[A-Za-z_]{1,30}\|>|<\|[A-Za-z_]{1,30}>/g, '')
  .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_match, a: string | undefined, b: string | undefined) => a ?? b ?? '')
  .replace(/^#{1,6}\s+/gm, '')
  .replace(/^(\s*)[*-]\s+/gm, '$1• ')
  .replace(/`([^`]+)`/g, '$1')

const CITATION = /\[((?:[nl]\d{1,6})(?:\s*,\s*[nl]\d{1,6})*)\]/g

/**
 * parseAnswer
 *
 * @description An answer as text and citations: each [n12] (or [n12, n4]) becomes a citation of the entity the
 *              handle stands for, titled as the scene names it, or marked gone when it has left the scene.
 */

export const parseAnswer = (raw: string, handles: HandleTable, exists: (ref: EntityRef) => boolean, title: (ref: EntityRef) => string): AnswerPart[] => {
  const text = plain(raw).trim()
  const parts: AnswerPart[] = []
  let last = 0
  for (const match of text.matchAll(CITATION)) {
    const at = match.index as number
    if (at > last) { parts.push({ type: 'text', text: text.slice(last, at) }) }
    for (const handle of match[1].split(/\s*,\s*/)) {
      const ref = handles.ref(handle)
      parts.push(ref
        ? { type: 'cite', handle, ref, title: exists(ref) ? title(ref) : handle, gone: !exists(ref) }
        : { type: 'cite', handle, title: handle, gone: true })
    }
    last = at + match[0].length
  }
  if (last < text.length) { parts.push({ type: 'text', text: text.slice(last) }) }
  return parts
}

export const citedRefs = (parts: AnswerPart[]): EntityRef[] => parts.flatMap((part) => part.type === 'cite' && part.ref && !part.gone ? [part.ref] : [])
