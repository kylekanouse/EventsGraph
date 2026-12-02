import {
  Color, DataTexture, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, PlaneGeometry, RGBAFormat,
  ShaderMaterial, Texture,
} from 'three'
import SceneStore, { BAND_POSITIONS, NODE_ICON, NODE_LIVE, Slot, stateCode } from '../scene/SceneStore'
import type { Rgb } from '../scene/SceneRenderer'
import IconAtlas from './IconAtlas'

export const ACTIVE_SCALE: number = 1.3

// A selected node's quad grows by this much so the halo has room outside the node's edge.
export const HALO_EXTENT: number = 1.25

const HALO_INNER: number = 1.06

// Band marks: dots side by side across the lower core, each with a dark rim so a mark in the core's own hue still
// reads, and all inside the double ring's inner line (0.52). An unfilled core keeps only its rim.
const MARK_Y: number = -0.22,
      MARK_STEP: number = 0.21,
      MARK_RADIUS: number = 0.1,
      MARK_RIM: number = 0.035,
      HOLLOW_INNER: number = 0.62

const WHITE: Color = new Color(1, 1, 1),
      HOVER_MIX: number = 0.35,
      DIMMED_FACTOR: number = 0.25,
      STATE_ACTIVE: number = stateCode('active'),
      STATE_DIMMED: number = stateCode('dimmed'),
      STATE_HIDDEN: number = stateCode('hidden')

// Nodes are camera-facing quads: a disc, or an icon from the atlas when iconUv has a size. Nodes are unlit, so a flat
// disc looks like a sphere at two triangles instead of hundreds.
const vertexShader = /* glsl */`
  attribute vec4 iconUv;
  attribute vec4 outline;
  attribute float halo;
  attribute vec4 band;
  attribute float hollow;
  varying vec4 vBand;
  varying float vHollow;
  varying vec2 vUv;
  varying vec2 vDisc;
  varying float vIcon;
  varying vec3 vTint;
  varying vec4 vOutline;
  varying float vHalo;
  void main() {
    float extent = mix(1.0, ${HALO_EXTENT.toFixed(2)}, halo);
    vOutline = outline;
    vHalo = halo;
    vBand = band;
    vHollow = hollow;
    vIcon = step(0.0001, iconUv.z);
    vUv = iconUv.xy + ((uv - 0.5) * extent + 0.5) * iconUv.zw;
    vDisc = position.xy * extent;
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
  uniform sampler2D map;
  uniform vec3 focus;
  varying vec2 vUv;
  varying vec2 vDisc;
  varying float vIcon;
  varying vec3 vTint;
  varying vec4 vOutline;
  varying float vHalo;
  varying vec4 vBand;
  varying float vHollow;
  // A mark is six bits a channel, offset by one so zero is empty.
  vec3 unpackMark(float packed) {
    float v = floor(packed + 0.5) - 1.0;
    return vec3(floor(v / 4096.0), mod(floor(v / 64.0), 64.0), mod(v, 64.0)) / 63.0;
  }
  // 0 outside every mark, 1 on a mark's rim, 2 inside it, with the mark's colour.
  float markAt(vec2 p, out vec3 color) {
    float count = ${BAND_POSITIONS.toFixed(1)};
    for (int i = 0; i < ${BAND_POSITIONS}; i++) {
      float packed = i == 0 ? vBand.x : i == 1 ? vBand.y : i == 2 ? vBand.z : vBand.w;
      if (packed < 0.5) continue;
      vec2 centre = vec2((float(i) - (count - 1.0) * 0.5) * ${MARK_STEP.toFixed(2)}, ${MARK_Y.toFixed(2)});
      float d = length(p - centre);
      if (d < ${MARK_RADIUS.toFixed(3)}) { color = unpackMark(packed); return 2.0; }
      if (d < ${(MARK_RADIUS + MARK_RIM).toFixed(3)}) { return 1.0; }
    }
    return 0.0;
  }
  void main() {
    vec3 color = vTint;
    float r = length(vDisc);
    // The halo sits outside the node's edge, past a gap, so the node keeps its own colour and ring.
    if (vHalo > 0.5 && r > 1.0) {
      if (r < ${HALO_INNER.toFixed(2)} || r > ${HALO_EXTENT.toFixed(2)}) discard;
      gl_FragColor = vec4(focus, 1.0);
      #include <colorspace_fragment>
      return;
    }
    // The ring sits inside the node's edge, so the node stays one quad: style 1 single, 2 double, 3 dashed.
    bool ring = vOutline.w > 0.5 && r > 0.78 && r <= 1.0;
    if (vOutline.w > 1.5 && vOutline.w < 2.5) { ring = ring || (r > 0.52 && r < 0.66); }
    if (vOutline.w > 2.5) { ring = ring && fract(atan(vDisc.y, vDisc.x) * 1.909859) < 0.5; }
    if (ring) {
      gl_FragColor = vec4(vOutline.rgb, 1.0);
      #include <colorspace_fragment>
      return;
    }
    if (r <= 1.0) {
      vec3 mark;
      float m = markAt(vDisc, mark);
      if (m > 1.5) {
        gl_FragColor = vec4(mark, 1.0);
        #include <colorspace_fragment>
        return;
      }
      if (m > 0.5) {
        gl_FragColor = vec4(vec3(0.0), 1.0);
        #include <colorspace_fragment>
        return;
      }
    }
    if (vHollow > 0.5 && r < ${HOLLOW_INNER.toFixed(2)}) discard;
    if (vIcon > 0.5) {
      vec4 texel = texture2D(map, vUv);
      if (texel.a < 0.5) discard;
      color *= texel.rgb;
    } else if (dot(vDisc, vDisc) > 1.0) {
      discard;
    }
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`

const writeMatrix = (array: Float32Array, slot: Slot, x: number, y: number, z: number, scale: number): void => {
  const o = slot * 16
  array[o] = scale; array[o + 1] = 0; array[o + 2] = 0; array[o + 3] = 0
  array[o + 4] = 0; array[o + 5] = scale; array[o + 6] = 0; array[o + 7] = 0
  array[o + 8] = 0; array[o + 9] = 0; array[o + 10] = scale; array[o + 11] = 0
  array[o + 12] = x; array[o + 13] = y; array[o + 14] = z; array[o + 15] = 1
}

/**
 * NodeLayer
 *
 * @description Every node in one instanced draw, indexed by slot. State and hover are per-instance colour and
 *              scale, and the outline a per-instance attribute; the shared material is never changed per node.
 */

export default class NodeLayer {

  readonly group            : Group                       = new Group()

  private _capacity         : number                      = 0

  private _mesh             : InstancedMesh | undefined

  private _iconUv           : InstancedBufferAttribute | undefined

  private _outline          : InstancedBufferAttribute | undefined

  private _halo             : InstancedBufferAttribute | undefined

  private _band             : InstancedBufferAttribute | undefined

  private _hollow           : InstancedBufferAttribute | undefined

  private _geometry         : PlaneGeometry               = new PlaneGeometry(2, 2)

  private _placeholder      : Texture                     = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat)

  private _material         : ShaderMaterial

  private _atlas            : IconAtlas

  private _iconSlots        : Uint8Array                  = new Uint8Array(0)

  private _scratch          : Color                       = new Color()

  private _colorsDirty      : boolean                     = true

  constructor(options: { focus?: Rgb } = {}) {
    this._placeholder.needsUpdate = true
    this._material = new ShaderMaterial({
      uniforms: { map: { value: this._placeholder }, focus: { value: new Color().fromArray(options.focus ?? [1, 1, 1]) } },
      vertexShader,
      fragmentShader,
    })
    this._atlas = new IconAtlas((): void => { this._colorsDirty = true })
    this.group.name = 'eg-node-layer'
  }

  get drawCalls(): number { return this._mesh ? 1 : 0 }

  isIcon(slot: Slot): boolean { return this._iconSlots[slot] === 1 }

  private _allocate(capacity: number): void {

    this._mesh?.removeFromParent()
    this._mesh?.dispose()

    this._iconUv = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    this._geometry.setAttribute('iconUv', this._iconUv)
    this._outline = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    this._outline.setUsage(DynamicDrawUsage)
    this._geometry.setAttribute('outline', this._outline)
    this._halo = new InstancedBufferAttribute(new Float32Array(capacity), 1)
    this._halo.setUsage(DynamicDrawUsage)
    this._geometry.setAttribute('halo', this._halo)
    this._band = new InstancedBufferAttribute(new Float32Array(capacity * BAND_POSITIONS), BAND_POSITIONS)
    this._band.setUsage(DynamicDrawUsage)
    this._geometry.setAttribute('band', this._band)
    this._hollow = new InstancedBufferAttribute(new Float32Array(capacity), 1)
    this._hollow.setUsage(DynamicDrawUsage)
    this._geometry.setAttribute('hollow', this._hollow)

    this._mesh = new InstancedMesh(this._geometry, this._material, capacity)
    this._mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this._mesh.setColorAt(0, this._scratch.set(0xffffff))
    this._mesh.instanceColor?.setUsage(DynamicDrawUsage)
    this._mesh.frustumCulled = false
    this._mesh.count = 0
    this._mesh.name = 'eg-nodes'
    this.group.add(this._mesh)

    const iconSlots = new Uint8Array(capacity)
    iconSlots.set(this._iconSlots.subarray(0, Math.min(this._iconSlots.length, capacity)))
    this._iconSlots = iconSlots

    this._capacity = capacity
    this._colorsDirty = true
  }

  private _resolveIcons(store: SceneStore): void {

    const uv = (this._iconUv as InstancedBufferAttribute).array as Float32Array

    for (let slot = 0; slot < store.nodeHighWater; slot++) {

      const flags = store.nodeFlags[slot]
      let icon = 0

      if ((flags & NODE_LIVE) && (flags & NODE_ICON)) {
        const url = store.nodeAt(slot)?.icon
        const cell = url ? this._atlas.cell(url) : undefined
        if (cell) {
          this._atlas.uv(cell.index, uv, slot * 4)
          icon = 1
        }
      }

      if (!icon) { uv.fill(0, slot * 4, slot * 4 + 4) }
      this._iconSlots[slot] = icon
    }

    if (this._atlas.texture && this._material.uniforms.map.value !== this._atlas.texture) {
      this._material.uniforms.map.value = this._atlas.texture
    }

    ;(this._iconUv as InstancedBufferAttribute).needsUpdate = true
  }

  private _writeColors(store: SceneStore, hovered: Slot | undefined): void {

    const mesh = this._mesh as InstancedMesh,
          color = this._scratch,
          halo = (this._halo as InstancedBufferAttribute).array as Float32Array

    for (let slot = 0; slot < store.nodeHighWater; slot++) {

      const state = store.nodeState[slot]

      halo[slot] = state === STATE_ACTIVE ? 1 : 0

      if (this._iconSlots[slot] === 1) {
        color.copy(WHITE)
      } else {
        color.fromArray(store.nodeColor, slot * 3)
      }

      if (state === STATE_DIMMED) { color.multiplyScalar(DIMMED_FACTOR) }
      if (slot === hovered) { color.lerp(WHITE, HOVER_MIX) }

      mesh.setColorAt(slot, color)
    }

    if (mesh.instanceColor) { mesh.instanceColor.needsUpdate = true }
    ;(this._halo as InstancedBufferAttribute).needsUpdate = true

    const outline = this._outline as InstancedBufferAttribute
    ;(outline.array as Float32Array).set(store.nodeOutline.subarray(0, store.nodeHighWater * 4))
    outline.needsUpdate = true

    const band = this._band as InstancedBufferAttribute
    ;(band.array as Float32Array).set(store.nodeBand.subarray(0, store.nodeHighWater * BAND_POSITIONS))
    band.needsUpdate = true
    const hollow = (this._hollow as InstancedBufferAttribute).array as Float32Array
    for (let slot = 0; slot < store.nodeHighWater; slot++) { hollow[slot] = store.nodeHollow[slot] }
    ;(this._hollow as InstancedBufferAttribute).needsUpdate = true
  }

  bandAt(slot: Slot): number[] { return Array.from((this._band?.array as Float32Array | undefined)?.subarray(slot * BAND_POSITIONS, (slot + 1) * BAND_POSITIONS) ?? []) }

  hollowAt(slot: Slot): number { return (this._hollow?.array as Float32Array | undefined)?.[slot] ?? 0 }

  haloAt(slot: Slot): number { return (this._halo?.array as Float32Array | undefined)?.[slot] ?? 0 }

  colorAt(slot: Slot): Rgb {
    const array = this._mesh?.instanceColor?.array as Float32Array | undefined
    return array ? [array[slot * 3], array[slot * 3 + 1], array[slot * 3 + 2]] : [0, 0, 0]
  }

  scaleAt(slot: Slot): number { return (this._mesh?.instanceMatrix.array as Float32Array | undefined)?.[slot * 16] ?? 0 }

  outlineAt(slot: Slot): number[] { return Array.from((this._outline?.array as Float32Array | undefined)?.subarray(slot * 4, slot * 4 + 4) ?? []) }

  sync(store: SceneStore, positions: Float32Array, hovered: Slot | undefined, colorsChanged: boolean): void {

    if (!this._mesh || this._capacity < store.nodeCapacity) { this._allocate(store.nodeCapacity) }

    const mesh = this._mesh as InstancedMesh

    if (colorsChanged || this._colorsDirty) {
      this._resolveIcons(store)
      this._writeColors(store, hovered)
      this._colorsDirty = false
    }

    const matrices = mesh.instanceMatrix.array as Float32Array,
          highWater = store.nodeHighWater

    for (let slot = 0; slot < highWater; slot++) {

      const live = (store.nodeFlags[slot] & NODE_LIVE) !== 0,
            state = store.nodeState[slot],
            visible = live && state !== STATE_HIDDEN && slot * 3 + 2 < positions.length,
            scale = visible ? store.nodeSize[slot] * (state === STATE_ACTIVE ? ACTIVE_SCALE * HALO_EXTENT : 1) : 0

      writeMatrix(matrices, slot, positions[slot * 3] || 0, positions[slot * 3 + 1] || 0, positions[slot * 3 + 2] || 0, scale)
    }

    mesh.count = highWater
    mesh.instanceMatrix.needsUpdate = true
  }

  dispose(): void {
    this._mesh?.dispose()
    this._geometry.dispose()
    this._material.dispose()
    this._placeholder.dispose()
    this._atlas.dispose()
    this.group.removeFromParent()
  }
}
