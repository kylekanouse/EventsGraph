// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { Mesh, MeshBasicMaterial } from 'three'
import { createDefaultNodeObject3D, createImageObject3D, getActiveMaterial, getIcon3D } from '../Utils'

describe('Utils shared node resources', () => {

  it('shares geometry and material between nodes with the same value and colour', () => {
    const a = createDefaultNodeObject3D(5, '#123456') as Mesh
    const b = createDefaultNodeObject3D(5, '#123456') as Mesh

    expect(a).not.toBe(b)
    expect(a.geometry).toBe(b.geometry)
    expect(a.material).toBe(b.material)
  })

  it('uses a different material per colour and a different geometry per size', () => {
    const a = createDefaultNodeObject3D(5, '#123456') as Mesh
    const b = createDefaultNodeObject3D(5, '#654321') as Mesh
    const c = createDefaultNodeObject3D(15, '#123456') as Mesh

    expect(a.material).not.toBe(b.material)
    expect(a.geometry).not.toBe(c.geometry)
  })

  it('applies the node colour to its material', () => {
    const mesh = createDefaultNodeObject3D(5, '#ff0000') as Mesh
    expect((mesh.material as MeshBasicMaterial).color.getHex()).toBe(0xff0000)
  })

  it('shares one material and geometry per icon URL', () => {
    const a = createImageObject3D('./icon-a.png') as Mesh
    const b = createImageObject3D('./icon-a.png') as Mesh
    const c = createImageObject3D('./icon-b.png') as Mesh

    expect(a.material).toBe(b.material)
    expect(a.geometry).toBe(c.geometry)
    expect(a.material).not.toBe(c.material)
  })

  it('getIcon3D picks the icon when a URL is given and the sphere otherwise', () => {
    const icon = getIcon3D('./icon-a.png', 5, '#123456') as Mesh
    const sphere = getIcon3D(undefined, 5, '#123456') as Mesh

    expect(icon.geometry.type).toBe('PlaneGeometry')
    expect(sphere.geometry.type).toBe('SphereGeometry')
  })
})

describe('getActiveMaterial', () => {

  it('returns a cached highlight clone and leaves the shared material unchanged', () => {
    const base = (createDefaultNodeObject3D(7, '#00ff00') as Mesh).material as MeshBasicMaterial

    const active = getActiveMaterial(base) as MeshBasicMaterial

    expect(active).not.toBe(base)
    expect(getActiveMaterial(base)).toBe(active)
    expect(active.color.getHex()).toBe(0xff6600)
    expect(base.color.getHex()).toBe(0x00ff00)
  })
})
