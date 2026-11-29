import { Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Object3D, PlaneGeometry, ShaderMaterial } from 'three'
import { Slot } from '../scene/SceneStore'

export const ACTIVITY_POOL: number = 2048

const DEFAULT_DURATION_MS: number = 1600

const PARTICLE_RADIUS: number = 2,
      PULSE_GROWTH: number = 1.5

const KIND_NONE: number = 0,
      KIND_LINK: number = 1,
      KIND_PULSE: number = 2

const vertexShader = /* glsl */`
  attribute float shape;
  varying vec2 vDisc;
  varying vec3 vTint;
  varying float vShape;
  void main() {
    vShape = shape;
    vDisc = position.xy;
    #ifdef USE_INSTANCING_COLOR
      vTint = instanceColor;
    #else
      vTint = vec3(1.0);
    #endif
    vec3 center = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
    float scale = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
    vec4 mvPosition = modelViewMatrix * vec4(center, 1.0);
    mvPosition.xy += position.xy * scale;
    gl_Position = projectionMatrix * mvPosition;
  }
`

const fragmentShader = /* glsl */`
  varying vec2 vDisc;
  varying vec3 vTint;
  varying float vShape;
  void main() {
    if (vShape > 0.5) {
      if (abs(vDisc.x) + abs(vDisc.y) > 1.0) discard;
    } else if (dot(vDisc, vDisc) > 1.0) {
      discard;
    }
    gl_FragColor = vec4(vTint, 0.9);
    #include <colorspace_fragment>
  }
`

export interface ActivitySpec {
  source: Slot
  target?: Slot
  color: [number, number, number]
  radius?: number
  durationMs?: number
  shape?: 'dot' | 'diamond'
}

export interface ActivityCounts {
  inFlight: number
  retired: number
  dropped: number
}

/**
 * ActivityLayer
 *
 * @description A fixed pool of particles (along a link) and pulses (on a node) in one instanced draw. Positions are
 *              interpolated on the CPU each frame from the drawn node positions; nothing is allocated per activity.
 */

export default class ActivityLayer {

  readonly mesh           : InstancedMesh

  private _capacity       : number

  private _kind           : Uint8Array

  private _source         : Uint32Array

  private _target         : Uint32Array

  private _start          : Float64Array

  private _radius         : Float32Array

  private _duration       : Float32Array

  private _shape          : InstancedBufferAttribute

  private _next           : number                      = 0

  private _inFlight       : number                      = 0

  private _retired        : number                      = 0

  private _dropped        : number                      = 0

  private _color          : Color                       = new Color()

  private _defaultDurationMs : number

  constructor(capacity: number = ACTIVITY_POOL, defaultDurationMs: number = DEFAULT_DURATION_MS) {

    this._capacity    = capacity
    this._defaultDurationMs = defaultDurationMs
    this._duration    = new Float32Array(capacity)
    this._kind        = new Uint8Array(capacity)
    this._source      = new Uint32Array(capacity)
    this._target      = new Uint32Array(capacity)
    this._start       = new Float64Array(capacity)
    this._radius      = new Float32Array(capacity)

    const material = new ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false })

    const geometry = new PlaneGeometry(2, 2)
    this._shape = new InstancedBufferAttribute(new Float32Array(capacity), 1)
    this._shape.setUsage(DynamicDrawUsage)
    geometry.setAttribute('shape', this._shape)

    this.mesh = new InstancedMesh(geometry, material, capacity)
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.mesh.setColorAt(0, this._color.set(0xffffff))
    this.mesh.instanceColor?.setUsage(DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.name = 'eg-activity-layer'
  }

  shapeAt(i: number): number { return (this._shape.array as Float32Array)[i] }

  get counts(): ActivityCounts { return { inFlight: this._inFlight, retired: this._retired, dropped: this._dropped } }

  // When the pool is full the oldest activity gives up its place, and is counted as dropped.
  emit(spec: ActivitySpec, nowMs: number): void {

    const i = this._next
    this._next = (this._next + 1) % this._capacity

    if (this._kind[i] !== KIND_NONE) {
      this._dropped++
    } else {
      this._inFlight++
    }

    this._kind[i]   = (spec.target === undefined) ? KIND_PULSE : KIND_LINK
    this._source[i] = spec.source
    this._target[i] = (spec.target === undefined) ? spec.source : spec.target
    this._start[i]  = nowMs
    this._radius[i] = spec.radius ?? PARTICLE_RADIUS
    this._duration[i] = Math.max(1, spec.durationMs ?? this._defaultDurationMs)

    ;(this._shape.array as Float32Array)[i] = spec.shape === 'diamond' ? 1 : 0
    this._shape.needsUpdate = true

    this.mesh.setColorAt(i, this._color.setRGB(spec.color[0], spec.color[1], spec.color[2]))
    if (this.mesh.instanceColor) { this.mesh.instanceColor.needsUpdate = true }
  }

  // A node slot can be reused straight away, so activities touching a removed node end with it.
  retireNodes(slots: Iterable<Slot>): void {
    const removed = new Set<Slot>(slots)
    if (!removed.size) { return }
    for (let i = 0; i < this._capacity; i++) {
      if (this._kind[i] !== KIND_NONE && (removed.has(this._source[i]) || removed.has(this._target[i]))) { this._end(i) }
    }
  }

  clear(): void {
    for (let i = 0; i < this._capacity; i++) {
      if (this._kind[i] !== KIND_NONE) { this._end(i) }
    }
  }

  private _end(i: number): void {
    this._kind[i] = KIND_NONE
    this._inFlight--
    this._retired++
  }

  sync(positions: Float32Array, nowMs: number): void {

    if (!this._inFlight && this.mesh.count === 0) { return }

    const m = this.mesh.instanceMatrix.array as Float32Array

    let highest = -1

    for (let i = 0; i < this._capacity; i++) {

      const o = i * 16
      let scale = 0, x = 0, y = 0, z = 0

      if (this._kind[i] !== KIND_NONE) {
        const t = (nowMs - this._start[i]) / this._duration[i]
        if (t >= 1) {
          this._end(i)
        } else {
          const s = this._source[i] * 3, e = this._target[i] * 3, u = Math.max(0, t)
          x = positions[s] + (positions[e] - positions[s]) * u
          y = positions[s + 1] + (positions[e + 1] - positions[s + 1]) * u
          z = positions[s + 2] + (positions[e + 2] - positions[s + 2]) * u
          scale = (this._kind[i] === KIND_PULSE) ? this._radius[i] * (1 + PULSE_GROWTH * u) : this._radius[i]
          highest = i
        }
      }

      m[o] = scale; m[o + 5] = scale; m[o + 10] = scale; m[o + 15] = 1
      m[o + 12] = x; m[o + 13] = y; m[o + 14] = z
    }

    this.mesh.count = highest + 1
    this.mesh.instanceMatrix.needsUpdate = true
  }

  attachTo(parent: Object3D): void { parent.add(this.mesh) }

  dispose(): void {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    ;(this.mesh.material as ShaderMaterial).dispose()
    this.mesh.dispose()
  }
}
