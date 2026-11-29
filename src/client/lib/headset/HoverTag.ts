import { Group } from 'three'
import ThreeMeshUI from 'three-mesh-ui'
import { HoverSummary } from '../../viewmodel/EntityDetails'
import { Point, faceYaw } from '../../viewmodel/placement'
import { FONT, MUTED, PANEL_BG, TEXT, clip } from './ui'

// The tag keeps about this angular height, in radians per metre of distance.
const SIZE_PER_METRE = 0.35

/**
 * HoverTag
 *
 * @description A small tag beside the node the pointer is over, pulled slightly toward the viewer and turned to face
 *              them. It replaces a head-locked tooltip, which follows the head and competes with the scene label.
 */

export default class HoverTag {

  readonly group: Group = new Group()

  private _title: any

  private _line: any

  constructor() {
    const block = new ThreeMeshUI.Block({
      width: 0.34, height: 0.1, padding: 0.01, borderRadius: 0.012, justifyContent: 'center', alignItems: 'start', textAlign: 'left',
      fontFamily: FONT.family, fontTexture: FONT.texture, fontSize: 0.024, fontColor: TEXT, backgroundColor: PANEL_BG, backgroundOpacity: 0.95,
    })
    this._title = new ThreeMeshUI.Text({ content: '' })
    this._line = new ThreeMeshUI.Text({ content: '', fontSize: 0.018, fontColor: MUTED })
    block.add(this._title, this._line)
    this.group.add(block)
    this.group.name = 'eg-headset-hover-tag'
    this.group.visible = false
  }

  show(summary: HoverSummary, node: Point, radius: number, camera: Point): void {
    this._title.set({ content: clip(summary.header.title, 26) + '\n' })
    const line = summary.values.map((v) => `${v.label} ${v.display}`).join(' - ') || (summary.header.kindLabel ?? '')
    this._line.set({ content: clip(summary.asks.length ? `${line}\nAsk: ${summary.asks.join(' - ')}` : line, 80) })
    const dx = camera.x - node.x, dy = camera.y - node.y, dz = camera.z - node.z
    const distance = Math.max(0.5, Math.hypot(dx, dy, dz))
    const pull = Math.min(radius * 1.2, distance * 0.3) / distance
    this.group.position.set(node.x + dx * pull, node.y + dy * pull + radius * 1.2, node.z + dz * pull)
    this.group.scale.setScalar(Math.max(0.5, distance * SIZE_PER_METRE))
    this.group.rotation.set(0, faceYaw(this.group.position, camera), 0)
    this.group.visible = true
  }

  hide(): void { this.group.visible = false }
}
