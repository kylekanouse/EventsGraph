import { Link, ManifestContext, Node } from '../../../../contract'

// What a device is, is its type: each takes its own identity, so the plan needs no colours of its own.
const DEVICE_TYPES = [
  { kind: 'Rack', label: 'Rack', plural: 'Racks' },
  { kind: 'Switch', label: 'Switch', plural: 'Switches' },
  { kind: 'AccessPoint', label: 'Access point', plural: 'Access points' },
  { kind: 'Printer', label: 'Printer', plural: 'Printers' },
  { kind: 'Display', label: 'Display', plural: 'Displays' },
  { kind: 'Bench', label: 'Lab bench', plural: 'Lab benches' },
  { kind: 'Power', label: 'Power', plural: 'Power' },
]

const device = (id: string, label: string, kind: string, room: string, x: number, z: number): Node => ({ id, kind, label, attrs: { room, x, z, level: 0 } })

// Positions in metres on the sample plan, which is 40 m by 20 m with its origin at the top left.
export const FLOOR_GRAPH: { nodes: Node[], links: Link[] } = {
  nodes: [
    device('rack-1', 'Rack 1', 'Rack', 'Server room', 3, 3),
    device('rack-2', 'Rack 2', 'Rack', 'Server room', 6, 3),
    device('rack-3', 'Rack 3', 'Rack', 'Server room', 9, 3),
    device('switch', 'Core switch', 'Switch', 'Server room', 12, 7),
    device('ap-a', 'Access point A', 'AccessPoint', 'Office A', 21, 5),
    device('printer-a', 'Printer', 'Printer', 'Office A', 17, 8),
    device('ap-b', 'Access point B', 'AccessPoint', 'Office B', 33, 5),
    device('display-b', 'Display B', 'Display', 'Office B', 37, 8),
    device('bench-1', 'Bench 1', 'Bench', 'Lab', 4, 15),
    device('bench-2', 'Bench 2', 'Bench', 'Lab', 10, 15),
    device('display-m', 'Meeting display', 'Display', 'Meeting room', 21, 16),
    device('ups', 'UPS', 'Power', 'Storage', 33, 15),
  ],
  links: [
    ...['rack-1', 'rack-2', 'rack-3', 'ap-a', 'printer-a', 'ap-b', 'display-b', 'bench-1', 'bench-2', 'display-m'].map((id): Link => ({ source: id, target: 'switch', kind: 'cabled' })),
    { source: 'ups', target: 'switch', kind: 'powers' },
  ],
}

export const FLOOR_CONTEXT: Omit<ManifestContext, 'params' | 'intents'> = {
  id: 'dummydata-floor',
  label: 'Equipment on a floor (sample)',
  streamable: false,
  fields: {
    node: [
      { key: 'room', label: 'Room', role: 'group' },
      { key: 'x', label: 'East', type: 'number', unit: 'm', role: 'position' },
      { key: 'z', label: 'South', type: 'number', unit: 'm', role: 'position' },
      { key: 'level', label: 'Floor', type: 'number', role: 'hidden' },
    ],
  },
  kinds: { node: DEVICE_TYPES, link: [{ kind: 'cabled', label: 'cabled to' }, { kind: 'powers', label: 'powers' }] },
  views: [{
    id: 'floor',
    label: 'Floor plan',
    space: {
      system: 'cartesian',
      x: { property: 'x', domain: [0, 40], range: [-200, 200], label: 'East', unit: 'm' },
      y: { property: 'level', domain: [0, 1], range: [0, 40] },
      z: { property: 'z', domain: [0, 20], range: [-100, 100], label: 'South', unit: 'm' },
    },
    scale: { metres: 1.2, height: 1.0 },
    foundation: [{ id: 'plan', label: 'Floor plan', primitive: 'image', asset: 'sample-floor-plan', style: { opacity: 0.9 } }],
    layers: [{ id: 'rooms', label: 'Room hulls', band: 'derived', derive: 'hull', group: 'room', select: { type: DEVICE_TYPES.map((t) => t.kind) }, style: { opacity: 0.5 } }],
    navigation: { desktop: 'fly', headset: 'grab' },
  }],
}
