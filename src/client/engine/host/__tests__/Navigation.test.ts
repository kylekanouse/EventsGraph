// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest'
import { Group, PerspectiveCamera, Vector3 } from 'three'
import Navigation from '../Navigation'
import { IDENTITY_TRANSFORM } from '../../scene/SceneRenderer'

const entity = (object3D: Group, lens?: PerspectiveCamera): any => Object.assign(document.createElement('div'), { object3D, getObject3D: () => lens })

const build = () => {
  const rigGroup = new Group(), cameraGroup = new Group(), lens = new PerspectiveCamera(80, 1.6, 0.1, 1000)
  rigGroup.add(cameraGroup)
  cameraGroup.add(lens)
  const scene = Object.assign(document.createElement('div'), { canvas: document.createElement('canvas') })
  const navigation = new Navigation({
    scene, rig: entity(rigGroup), camera: entity(cameraGroup, lens), hands: [],
    setWorld: () => undefined, world: () => IDENTITY_TRANSFORM,
  })
  const inputs = vi.fn()
  navigation.onInput(inputs)
  return { navigation, scene, rig: rigGroup, lens, inputs }
}

describe('Navigation movement', () => {

  it('says how to move as the desktop mode changes, once per change', () => {
    const { navigation } = build()
    const said = vi.fn()
    navigation.onMovement(said)
    expect(navigation.movement).toContain('WASD')
    navigation.setDesktop('orbit', undefined)
    navigation.setDesktop('orbit', undefined)
    expect(said.mock.calls).toEqual([[navigation.movement]])
    expect(navigation.movement).toContain('orbit')
    navigation.switchDesktop('fly')
    expect(said).toHaveBeenCalledTimes(2)
  })
})

let now = 0

afterEach(() => { vi.restoreAllMocks() })

describe('Navigation camera input', () => {

  const home = { position: [0, 0, 300] as [number, number, number], target: [0, 0, 0] as [number, number, number] }

  it('is not a click that leaves the camera where it was, nor a move Navigation made itself', () => {
    const { navigation, scene, inputs } = build()
    navigation.setDesktop('fly', home)
    navigation.tick()
    scene.dispatchEvent(new Event('pointerdown'))
    navigation.tick()
    navigation.look({ position: [50, 0, 300], target: [0, 0, 0] })
    navigation.tick()
    expect(inputs).not.toHaveBeenCalled()
  })

  it('is the camera moving or turning by anything else, such as movement controls or a drag', () => {
    const { navigation, rig, lens, inputs } = build()
    navigation.setDesktop('fly', home)
    navigation.tick()
    rig.position.x += 5
    navigation.tick()
    expect(inputs).toHaveBeenCalledTimes(1)
    lens.parent!.rotation.y += 0.1
    navigation.tick()
    expect(inputs).toHaveBeenCalledTimes(2)
  })

  it('lets a travel arrive, and stops it where it is when the camera is moved on the way', () => {
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const to = { position: [100, 0, 500] as [number, number, number], target: [100, 0, 0] as [number, number, number] }

    now = 0
    const arriving = build()
    arriving.navigation.setDesktop('fly', home)
    arriving.navigation.tick()
    arriving.navigation.travel(to, 1000)
    for (now = 0; now <= 1000; now += 100) { arriving.navigation.tick() }
    expect(arriving.lens.getWorldPosition(new Vector3()).toArray().map(Math.round)).toEqual([100, 0, 500])
    expect(arriving.inputs).not.toHaveBeenCalled()

    now = 0
    const stopped = build()
    stopped.navigation.setDesktop('fly', home)
    stopped.navigation.tick()
    stopped.navigation.travel(to, 1000)
    for (now = 0; now <= 300; now += 100) { stopped.navigation.tick() }
    stopped.rig.position.y += 20
    for (; now <= 1000; now += 100) { stopped.navigation.tick() }
    expect(stopped.inputs).toHaveBeenCalledTimes(1)
    const at = stopped.lens.getWorldPosition(new Vector3())
    expect(at.x).toBeLessThan(50)
    expect(at.y).toBeCloseTo(20, 6)
  })
})
