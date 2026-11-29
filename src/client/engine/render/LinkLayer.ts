import { BufferAttribute, BufferGeometry, DynamicDrawUsage, LineBasicMaterial, LineSegments } from 'three'
import SceneStore, { stateCode } from '../scene/SceneStore'

const LINK_OPACITY: number = 0.3

const STATE_HIDDEN: number = stateCode('hidden')

/**
 * LinkLayer
 *
 * @description Every link in one LineSegments draw, rewritten from the displayed positions. A link to a hidden node
 *              is not drawn.
 */

export default class LinkLayer {

  private _lines          : LineSegments | undefined

  private _geometry       : BufferGeometry | undefined

  private _material       : LineBasicMaterial       = new LineBasicMaterial({
                                                        vertexColors: true, transparent: true, opacity: LINK_OPACITY, depthWrite: false,
                                                      })

  private _capacity       : number                  = 0

  private _parent         : { add(o: LineSegments): unknown }

  constructor(parent: { add(o: LineSegments): unknown }) {
    this._parent = parent
  }

  get drawCalls(): number { return this._lines ? 1 : 0 }

  private _allocate(capacity: number): void {

    this._lines?.removeFromParent()
    this._geometry?.dispose()

    const geometry = new BufferGeometry(),
          position = new BufferAttribute(new Float32Array(capacity * 6), 3),
          color = new BufferAttribute(new Float32Array(capacity * 6), 3)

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
  }

  sync(store: SceneStore, positions: Float32Array, colorsChanged: boolean): void {

    let reallocated = false
    if (!this._lines || this._capacity < store.linkCapacity) { this._allocate(store.linkCapacity); reallocated = true }

    const geometry = this._geometry as BufferGeometry,
          position = geometry.getAttribute('position') as BufferAttribute,
          out = position.array as Float32Array,
          highWater = store.linkHighWater

    for (let slot = 0; slot < highWater; slot++) {
      const o = slot * 6
      const source = store.linkSource[slot], target = store.linkTarget[slot]
      if (!store.linkLive[slot] || store.linkHidden[slot] || store.nodeState[source] === STATE_HIDDEN || store.nodeState[target] === STATE_HIDDEN) {
        out.fill(0, o, o + 6)
        continue
      }
      const s = source * 3, t = target * 3
      out[o] = positions[s]; out[o + 1] = positions[s + 1]; out[o + 2] = positions[s + 2]
      out[o + 3] = positions[t]; out[o + 4] = positions[t + 1]; out[o + 5] = positions[t + 2]
    }

    position.needsUpdate = true

    if (colorsChanged || reallocated) {
      const color = geometry.getAttribute('color') as BufferAttribute,
            colors = color.array as Float32Array
      for (let slot = 0; slot < highWater; slot++) {
        const c = slot * 3, o = slot * 6
        colors[o] = colors[o + 3] = store.linkColor[c]
        colors[o + 1] = colors[o + 4] = store.linkColor[c + 1]
        colors[o + 2] = colors[o + 5] = store.linkColor[c + 2]
      }
      color.needsUpdate = true
    }

    geometry.setDrawRange(0, highWater * 2)
  }

  dispose(): void {
    this._lines?.removeFromParent()
    this._geometry?.dispose()
    this._material.dispose()
  }
}
