import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Group, LineBasicMaterial, LineDashedMaterial, LineSegments, Material, Mesh, MeshBasicMaterial,
  Object3D, PlaneGeometry, SphereGeometry, SRGBColorSpace, TextureLoader, Vector3,
} from 'three'
import SpriteText from 'three-spritetext'
import type { ReferenceItem } from '../scene/SceneRenderer'
import { labelScale } from './LabelLayer'

const LABEL_HEIGHT: number = 3

interface Built {
  item: ReferenceItem
  object: Object3D
  centre: Vector3
  labels: SpriteText[]
}

// Fades fragments on the far side of a sphere: the normal at a point is the direction from the sphere's centre.
const fadeAway = (material: Material, centre: [number, number, number]): void => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.egCentre = { value: new Vector3(...centre) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 egCentre;\nvarying float egFacing;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvec4 egCentreView = modelViewMatrix * vec4(egCentre, 1.0);\negFacing = dot(normalize(mvPosition.xyz - egCentreView.xyz), normalize(-mvPosition.xyz));')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float egFacing;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a *= smoothstep(-0.05, 0.2, egFacing);')
  }
}

const colorOf = (rgb: [number, number, number]): Color => new Color(rgb[0], rgb[1], rgb[2])

const centreOf = (positions: Float32Array): Vector3 => {
  const c = new Vector3()
  const n = positions.length / 3
  for (let i = 0; i < positions.length; i += 3) { c.x += positions[i]; c.y += positions[i + 1]; c.z += positions[i + 2] }
  return n ? c.divideScalar(n) : c
}

const sameGeometry = (a: ReferenceItem, b: ReferenceItem): boolean => {
  if (a.kind === 'lines' && b.kind === 'lines') { return a.segments === b.segments && String(a.facing) === String(b.facing) && String(a.dash) === String(b.dash) }
  if (a.kind === 'fill' && b.kind === 'fill') { return a.triangles === b.triangles && String(a.facing) === String(b.facing) }
  if (a.kind === 'surface' && b.kind === 'surface') { return a.shape === b.shape && String(a.centre) === String(b.centre) && String(a.size) === String(b.size) }
  if (a.kind === 'image' && b.kind === 'image') { return a.url === b.url && String(a.centre) === String(b.centre) && String(a.size) === String(b.size) }
  return a.kind === 'labels' && b.kind === 'labels' && a.labels === b.labels && a.color === b.color
}

const restyle = (built: Built, item: ReferenceItem): void => {
  built.item = item
  if (item.kind === 'labels') { return }
  const material = (built.object as Object3D & { material?: LineBasicMaterial | MeshBasicMaterial }).material
  if (!material) { return }
  if (item.kind !== 'image') { material.color.copy(colorOf(item.color)) }
  material.opacity = item.opacity
}

const dispose = ({ object }: Built): void => {
  object.removeFromParent()
  object.traverse((o) => {
    const disposable = o as Object3D & { geometry?: { dispose(): void }, material?: { dispose(): void, map?: { dispose(): void } } }
    disposable.geometry?.dispose()
    disposable.material?.map?.dispose()
    disposable.material?.dispose()
  })
}

/**
 * ReferenceLayer
 *
 * @description Geometry that is not data: line sets and fills in one draw each, translucent surfaces and labels, drawn behind
 *              the data, never picked, each shown only while the camera is within its distance range.
 */

export default class ReferenceLayer {

  readonly group          : Group                   = new Group()

  private _groups         : Map<string, Built[]>    = new Map()

  constructor() {
    this.group.name = 'eg-reference-layer'
  }

  private get _built(): Built[] { return [...this._groups.values()].flat() }

  get drawCalls(): number { return this._built.filter((b) => b.object.visible).length }

  // An item that keeps its id and geometry keeps its buffers; only its look changes.
  set(items: ReferenceItem[], group: string = 'default'): void {
    const before = new Map((this._groups.get(group) ?? []).map((built) => [built.item.id, built]))
    const next = items.map((item) => {
      const kept = before.get(item.id)
      if (kept && sameGeometry(kept.item, item)) {
        before.delete(item.id)
        restyle(kept, item)
        return kept
      }
      const built = this._build(item)
      this.group.add(built.object)
      return built
    })
    before.forEach(dispose)
    this._groups.set(group, next)
  }

  private _build(item: ReferenceItem): Built {

    if (item.kind === 'lines') {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(item.segments, 3))
      const look = { color: colorOf(item.color), transparent: true, opacity: item.opacity, depthWrite: false }
      const material = item.dash ? new LineDashedMaterial({ ...look, dashSize: item.dash[0], gapSize: item.dash[1] }) : new LineBasicMaterial(look)
      if (item.facing) { fadeAway(material, item.facing) }
      const lines = new LineSegments(geometry, material)
      if (item.dash) { lines.computeLineDistances() }
      lines.renderOrder = -1
      lines.frustumCulled = false
      return { item, object: lines, centre: centreOf(item.segments), labels: [] }
    }

    // Between the surface and the lines: lines drawn on a fill stay sharp.
    if (item.kind === 'fill') {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(item.triangles, 3))
      const material = new MeshBasicMaterial({ color: colorOf(item.color), transparent: true, opacity: item.opacity, depthWrite: false, side: DoubleSide })
      if (item.facing) { fadeAway(material, item.facing) }
      const mesh = new Mesh(geometry, material)
      mesh.renderOrder = -1.5
      mesh.frustumCulled = false
      return { item, object: mesh, centre: centreOf(item.triangles), labels: [] }
    }

    if (item.kind === 'surface') {
      const geometry = item.shape === 'sphere' ? new SphereGeometry(item.size[0], 48, 24) : new PlaneGeometry(item.size[0], item.size[1]).rotateX(-Math.PI / 2)
      const mesh = new Mesh(geometry, new MeshBasicMaterial({ color: colorOf(item.color), transparent: true, opacity: item.opacity, depthWrite: false, side: DoubleSide }))
      mesh.position.set(...item.centre)
      mesh.renderOrder = -2
      return { item, object: mesh, centre: new Vector3(...item.centre), labels: [] }
    }

    if (item.kind === 'image') {
      const material = new MeshBasicMaterial({ transparent: true, opacity: item.opacity, depthWrite: false, side: DoubleSide })
      new TextureLoader().load(item.url, (texture) => {
        texture.colorSpace = SRGBColorSpace
        material.map = texture
        material.needsUpdate = true
      }, undefined, () => console.warn('EventsGraph | reference image not loaded', item.url))
      const mesh = new Mesh(new PlaneGeometry(item.size[0], item.size[1]).rotateX(-Math.PI / 2), material)
      mesh.position.set(...item.centre)
      mesh.renderOrder = -2
      return { item, object: mesh, centre: new Vector3(...item.centre), labels: [] }
    }

    const group = new Group()
    const labels = item.labels.map(({ text, position }) => {
      const sprite = new SpriteText(text)
      sprite.color = item.color ?? 'slategrey'
      sprite.textHeight = LABEL_HEIGHT
      sprite.position.set(...position)
      group.add(sprite)
      return sprite
    })
    return { item, object: group, centre: centreOf(new Float32Array(item.labels.flatMap((l) => l.position))), labels }
  }

  // The camera in the scene's own coordinates.
  sync(camera: Vector3 | undefined): void {
    if (!camera) { return }
    this._built.forEach(({ item, object, centre, labels }) => {
      const d = camera.distanceTo(centre)
      object.visible = item.visible !== false && (!item.distance || (d >= item.distance[0] && d <= item.distance[1]))
      if (!object.visible) { return }
      labels.forEach((sprite) => {
        const height = LABEL_HEIGHT * labelScale(camera.distanceTo(sprite.position))
        if (sprite.textHeight !== height) { sprite.textHeight = height }
      })
    })
  }

  clear(): void {
    this._built.forEach(dispose)
    this._groups.clear()
  }

  dispose(): void {
    this.clear()
    this.group.removeFromParent()
  }
}
