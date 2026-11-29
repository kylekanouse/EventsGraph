import { describe, it, expect } from 'vitest'
import { PANEL_RULES, cameraYawOf, placePanel } from '../placement'
import { ROWS_PER_PAGE, documentRows, pagesOf, tabsWithContent } from '../paging'
import { EntityDetails } from '../EntityDetails'

const DEG = Math.PI / 180
const origin = { x: 0, y: 1.6, z: 0 }
const ahead = cameraYawOf({ x: 0, y: 0, z: -1 })

const geometry = (p: ReturnType<typeof placePanel>, camera = origin) => {
  const dx = p.position.x - camera.x, dy = p.position.y - camera.y, dz = p.position.z - camera.z
  const distance = Math.hypot(dx, dy, dz)
  return { distance, pitch: Math.asin(dy / distance) / DEG, yaw: Math.atan2(-dx, -dz) / DEG, angle: 2 * Math.atan(PANEL_RULES.height * p.scale / (2 * distance)) / DEG }
}

describe('placePanel', () => {

  it('clamps distance to 1–3 m and never under 0.75 m', () => {
    expect(geometry(placePanel(origin, ahead, { x: 0, y: 1.6, z: -100 }, 5)).distance).toBeCloseTo(3)
    expect(geometry(placePanel(origin, ahead, { x: 0, y: 1.6, z: -0.2 }, 0.1)).distance).toBeCloseTo(1)
    expect(geometry(placePanel(origin, ahead, { x: 0, y: 1.6, z: -0.2 }, 0.1, { ...PANEL_RULES, minDistance: 0.2 })).distance).toBeCloseTo(0.75)
  })

  it('keeps the panel between 35° below and 10° above the horizon', () => {
    expect(geometry(placePanel(origin, ahead, { x: 0, y: -50, z: -10 }, 1)).pitch).toBeCloseTo(-35)
    expect(geometry(placePanel(origin, ahead, { x: 0, y: 80, z: -10 }, 1)).pitch).toBeCloseTo(10)
    expect(geometry(placePanel(origin, ahead, { x: 0, y: 1.1, z: -2 }, 0.1)).pitch).toBeLessThan(0)
  })

  it('stays inside the central field even when the node is behind the viewer', () => {
    expect(Math.abs(geometry(placePanel(origin, ahead, { x: 10, y: 1.6, z: 5 }, 1)).yaw)).toBeCloseTo(20.5)
    expect(geometry(placePanel(origin, ahead, { x: -1, y: 1.6, z: -10 }, 1)).yaw).toBeGreaterThan(0)
  })

  it('keeps the angular size within limits and faces the viewer about the vertical axis', () => {
    const near = placePanel(origin, ahead, { x: 0, y: 1.6, z: -1.2 }, 0.1)
    const far = placePanel(origin, ahead, { x: 0, y: 1.6, z: -50 }, 1)
    ;[near, far].forEach((p) => {
      const { angle } = geometry(p)
      expect(angle).toBeGreaterThanOrEqual(PANEL_RULES.minAngle - 1e-6)
      expect(angle).toBeLessThanOrEqual(PANEL_RULES.maxAngle + 1e-6)
    })
    expect(far.yaw).toBeCloseTo(0)
  })
})

const details = (overrides: Partial<EntityDetails> = {}): EntityDetails => ({
  ref: { node: 'svc' },
  header: { title: 'Service 7', id: 'svc', kindLabel: 'Service' },
  summary: [{ key: 'status', label: 'Status', value: 'down', display: 'down', role: 'health', basis: 'declared' }],
  fields: Array.from({ length: 8 }, (_, i) => ({ key: 'f' + i, label: 'F' + i, value: i, display: String(i), role: 'detail' as const, basis: 'inferred' as const })),
  connections: [{ ref: { node: 'gw' }, title: 'Gateway', phrase: 'called by', direction: 'in', requests60s: 3 }],
  activity: { counts: { request: 3 }, errors60s: 1, means: {}, fields: [{ key: 'latencyMs', label: 'Latency', unit: 'ms', value: 120, display: '120', role: 'primary', basis: 'declared' }], recent: [] },
  record: {},
  actions: [{ id: 'expand', label: 'Show dependencies', effect: 'read' }],
  ...overrides,
})

describe('pagesOf', () => {

  it('cuts the same details into tabs of at most six rows', () => {
    const pages = pagesOf(details(), undefined)
    expect(pages.fields.map((page) => page.length)).toEqual([ROWS_PER_PAGE, 2])
    expect(pages.summary[0].map((r) => [r.label, r.value])).toEqual([['Kind', 'Service'], ['Status', 'down'], ['Errors, last 60 s', '1']])
    expect(pages.links[0][0]).toEqual({ label: 'called by', value: 'Gateway', select: { node: 'gw' } })
    expect(pages.activity[0].map((r) => r.label)).toEqual(['request', 'Mean Latency, ms'])
    expect(pages.actions[0][0].action?.id).toBe('expand')
  })

  it('adds the source\'s answer as rows, and lists only tabs with something in them', () => {
    const rows = documentRows({ sections: [
      { title: 'Facts', fields: [{ label: 'Uptime', value: 99.5, unit: '%' }] },
      { title: 'Deploys', table: { columns: ['When', 'Version'], rows: [['2 h ago', 'release 42']] } },
      { title: 'Elsewhere', links: [{ title: 'Runbook', url: 'https://runbooks.example.com/svc' }] },
    ] })
    expect(rows.map((r) => [r.label, r.value])).toEqual([['Uptime, %', '99.5'], ['2 h ago', 'release 42'], ['Runbook', 'opens in the browser']])
    expect(rows[2].action?.url).toBe('https://runbooks.example.com/svc')
    expect(tabsWithContent(pagesOf(details({ fields: [], connections: [], actions: [] }), undefined))).toEqual(['summary', 'activity'])
  })
})
