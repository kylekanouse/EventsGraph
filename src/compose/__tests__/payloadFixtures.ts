// Payloads both the server's feed boundary and a browser's own sources must judge alike.
export const PAYLOAD_FIXTURES: Array<{ name: string, raw: unknown, accepted: boolean, nodeUrl?: string }> = [
  { name: 'a plain snapshot', raw: { type: 'snapshot', graph: { nodes: [{ id: 'a', kind: 'service', attrs: { level: 1 } }], links: [] } }, accepted: true },
  { name: 'a node with an http url keeps it', raw: { type: 'snapshot', graph: { nodes: [{ id: 'a', url: 'https://example.com/a' }], links: [] } }, accepted: true, nodeUrl: 'https://example.com/a' },
  { name: 'a node with a script url loses it', raw: { type: 'snapshot', graph: { nodes: [{ id: 'a', url: 'javascript:alert(1)' }], links: [] } }, accepted: true },
  { name: 'an unknown key', raw: { type: 'snapshot', graph: { nodes: [{ id: 'a', secret: true }], links: [] } }, accepted: false },
  { name: 'too many attrs', raw: { type: 'snapshot', graph: { nodes: [{ id: 'a', attrs: Object.fromEntries(Array.from({ length: 40 }, (_v, i) => [`k${i}`, i])) }], links: [] } }, accepted: false },
  { name: 'an id too long', raw: { type: 'snapshot', graph: { nodes: [{ id: 'x'.repeat(300) }], links: [] } }, accepted: false },
]
