import { Link, ManifestContext, Node } from '../../../../contract'

const device = (id: string, label: string, type: string, room: string, x: number, z: number): Node => ({ id, kind: 'device', label, attrs: { type, room, x, z, level: 0 } })

// Positions in metres on the sample plan, which is 40 m by 20 m with its origin at the top left.
export const FLOOR_GRAPH: { nodes: Node[], links: Link[] } = {
  nodes: [
    device('rack-1', 'Rack 1', 'rack', 'Server room', 3, 3),
    device('rack-2', 'Rack 2', 'rack', 'Server room', 6, 3),
    device('rack-3', 'Rack 3', 'rack', 'Server room', 9, 3),
    device('switch', 'Core switch', 'switch', 'Server room', 12, 7),
    device('ap-a', 'Access point A', 'access point', 'Office A', 21, 5),
    device('printer-a', 'Printer', 'printer', 'Office A', 17, 8),
    device('ap-b', 'Access point B', 'access point', 'Office B', 33, 5),
    device('display-b', 'Display B', 'display', 'Office B', 37, 8),
    device('bench-1', 'Bench 1', 'bench', 'Lab', 4, 15),
    device('bench-2', 'Bench 2', 'bench', 'Lab', 10, 15),
    device('display-m', 'Meeting display', 'display', 'Meeting room', 21, 16),
    device('ups', 'UPS', 'power', 'Storage', 33, 15),
  ],
  links: [
    ...['rack-1', 'rack-2', 'rack-3', 'ap-a', 'printer-a', 'ap-b', 'display-b', 'bench-1', 'bench-2', 'display-m'].map((id): Link => ({ source: id, target: 'switch', kind: 'cabled' })),
    { source: 'ups', target: 'switch', kind: 'powers' },
  ],
}

export const FLOOR_CONTEXT: Omit<ManifestContext, 'params' | 'actions'> = {
  id: 'dummydata-floor',
  label: 'Equipment on a floor (sample)',
  streamable: false,
  fields: {
    node: [
      { key: 'type', label: 'Type' },
      { key: 'room', label: 'Room', role: 'group' },
      { key: 'x', label: 'East', type: 'number', unit: 'm', role: 'position' },
      { key: 'z', label: 'South', type: 'number', unit: 'm', role: 'position' },
      { key: 'level', label: 'Floor', type: 'number', role: 'hidden' },
    ],
  },
  kinds: { node: [{ kind: 'device', label: 'Device', plural: 'Devices' }], link: [{ kind: 'cabled', label: 'cabled to' }, { kind: 'powers', label: 'powers' }] },
  encoding: {
    nodes: [{
      match: { kind: 'device' },
      color: { from: 'attrs.type', map: { rack: '#58a6ff', switch: '#f0f6fc', 'access point': '#3fb950', printer: '#8b949e', display: '#bc8cff', bench: '#e3b341', power: '#ff7b72' }, default: '#8b949e', labels: { rack: 'Rack', switch: 'Switch', 'access point': 'Access point', printer: 'Printer', display: 'Display', bench: 'Lab bench', power: 'Power' } },
      size: 5,
    }],
  },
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
    layers: [{ id: 'rooms', label: 'Room hulls', band: 'derived', derive: 'hull', group: 'room', select: { type: 'device' }, style: { opacity: 0.5 } }],
    navigation: { desktop: 'orbit', headset: 'grab' },
  }],
}
