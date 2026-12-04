import { BufferAttribute, BufferGeometry, DynamicDrawUsage, LineBasicMaterial, LineSegments } from 'three'
import SceneStore, { MAX_STRANDS, stateCode } from '../scene/SceneStore'

const LINK_OPACITY: number = 0.3

// Strand spacing as a share of the smaller end's radius, so all strands leave and reach their nodes.
const STRAND_GAP: number = 0.6

const STATE_HIDDEN: number = stateCode('hidden')

/**
 * LinkLayer
 *
 * @description Every link in one LineSegments draw, rewritten from the displayed positions. A link to a hidden node
 *              is not drawn. A link of several relation types draws one strand per type, side by side across the
 *              link, in the store's strand colours and opacities.
 */

export default class LinkLayer {

  private _lines          : LineSegments | undefined

  private _geometry       : BufferGeometry | undefined

  private _material       : LineBasicMaterial       = new LineBasicMaterial({
                                                        vertexColors: true, transparent: true, opacity: LINK_OPACITY, depthWrite: false,
                                                      })

  private _capacity       : number                  = 0

  private _stride         : number                  = 1

  private _parent         : { add(o: LineSegments): unknown }

  constructor(parent: { add(o: LineSegments): unknown }) {
    this._parent = parent
  }

  get drawCalls(): number { return this._lines ? 1 : 0 }

  private _allocate(capacity: number, stride: number): void {

    this._lines?.removeFromParent()
    this._geometry?.dispose()

    const geometry = new BufferGeometry(),
          position = new BufferAttribute(new Float32Array(capacity * stride * 6), 3),
          color = new BufferAttribute(new Float32Array(capacity * stride * 8), 4)

    position.setUsage(DynamicDrawUsage)
    color.setUsage(DynamicDrawUsage)
    geometry.setAttribute('position', position)
    geometry.setAttribute('color', color)

    this._geometry = geometry
    this._lines = new LineSegments(geometry, this._material)
    this._lines.frustumCulled = false
    this._lines.name = 'eg-link-layer'
    this._parent.add(this._lines)
    this._capacity = capacity
    this._stride = stride
  }

  // With the camera, strands spread across the line of sight so they stay apart on screen.
  sync(store: SceneStore, positions: Float32Array, colorsChanged: boolean, camera?: { x: number, y: number, z: number }): void {

    const stride = store.strandStride
    let reallocated = false
    if (!this._lines || this._capacity < store.linkCapacity || this._stride !== stride) { this._allocate(store.linkCapacity, stride); reallocated = true }

    const geometry = this._geometry as BufferGeometry,
          position = geometry.getAttribute('position') as BufferAttribute,
          out = position.array as Float32Array,
          highWater = store.linkHighWater

    for (let slot = 0; slot < highWater; slot++) {
      const first = slot * stride * 6
      const source = store.linkSource[slot], target = store.linkTarget[slot]
      if (!store.linkLive[slot] || store.linkHidden[slot] || store.nodeState[source] === STATE_HIDDEN || store.nodeState[target] === STATE_HIDDEN) {
        out.fill(0, first, first + stride * 6)
        continue
      }
      const s = source * 3, t = target * 3,
            strands = Math.min(store.linkStrands[slot] || 1, stride),
            hiddenStrands = store.linkStrandHidden[slot]
      let ox = 0, oy = 0, oz = 0
      if (strands > 1) {
        const dx = positions[t] - positions[s], dy = positions[t + 1] - positions[s + 1], dz = positions[t + 2] - positions[s + 2]
        let px = 0, py = 0, pz = 0
        if (camera) {
          const vx = (positions[s] + positions[t]) / 2 - camera.x, vy = (positions[s + 1] + positions[t + 1]) / 2 - camera.y, vz = (positions[s + 2] + positions[t + 2]) / 2 - camera.z
          px = dy * vz - dz * vy; py = dz * vx - dx * vz; pz = dx * vy - dy * vx
        }
        // Seen end on, or without a camera: across the link and level with the floor, or along x for a vertical link.
        if (px * px + py * py + pz * pz < 1e-12) { px = -dz; py = 0; pz = dx }
        if (px * px + py * py + pz * pz < 1e-12) { px = Math.abs(dy); py = 0; pz = 0 }
        const length = Math.hypot(px, py, pz) || 1,
              radius = Math.min(store.nodeSize[source], store.nodeSize[target]),
              gap = STRAND_GAP * (radius > 0 ? radius : 1) / length
        ox = px * gap; oy = py * gap; oz = pz * gap
      }
      for (let i = 0; i < stride; i++) {
        const o = first + i * 6
        if (i >= strands || (hiddenStrands & (1 << i))) { out.fill(0, o, o + 6); continue }
        const k = i - (strands - 1) / 2,
              x = ox * k, y = oy * k, z = oz * k
        out[o] = positions[s] + x; out[o + 1] = positions[s + 1] + y; out[o + 2] = positions[s + 2] + z
        out[o + 3] = positions[t] + x; out[o + 4] = positions[t + 1] + y; out[o + 5] = positions[t + 2] + z
      }
    }

    position.needsUpdate = true

    if (colorsChanged || reallocated) {
      const color = geometry.getAttribute('color') as BufferAttribute,
            colors = color.array as Float32Array
      for (let slot = 0; slot < highWater; slot++) {
        for (let i = 0; i < stride; i++) {
          const strand = slot * MAX_STRANDS + i, c = strand * 3, o = (slot * stride + i) * 8
          colors[o] = colors[o + 4] = store.linkStrandColor[c]
          colors[o + 1] = colors[o + 5] = store.linkStrandColor[c + 1]
          colors[o + 2] = colors[o + 6] = store.linkStrandColor[c + 2]
          colors[o + 3] = colors[o + 7] = store.linkStrandAlpha[strand]
        }
      }
      color.needsUpdate = true
    }

    geometry.setDrawRange(0, highWater * stride * 2)
  }

  dispose(): void {
    this._lines?.removeFromParent()
    this._geometry?.dispose()
    this._material.dispose()
  }
}
