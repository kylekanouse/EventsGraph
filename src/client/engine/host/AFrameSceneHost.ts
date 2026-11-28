import 'aframe-extras'
import { Group, Object3D, WebGLRenderer } from 'three'

const COMPONENT: string = 'eg-scene-engine'

type HostedElement = HTMLElement & { egHost?: AFrameSceneHost }

const registerComponent = (): void => {
  const aframe = (globalThis as unknown as { AFRAME?: any }).AFRAME
  if (!aframe || aframe.components[COMPONENT]) { return }
  aframe.registerComponent(COMPONENT, {
    init(this: { el: any }): void { (this.el as HostedElement).egHost?.mounted(this.el.object3D) },
    tick(this: { el: any }, time: number, timeDelta: number): void { (this.el as HostedElement).egHost?.ticked(time, timeDelta) },
    remove(this: { el: any }): void { (this.el as HostedElement).egHost?.unmounted() },
  })
}

registerComponent()

const el = (tag: string, attributes: Record<string, string> = {}): HTMLElement => {
  const element = document.createElement(tag)
  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value))
  return element
}

/**
 * AFrameSceneHost
 *
 * @description The XR host for the engine: builds the A-Frame scene, camera rig, tooltips and laser controllers,
 *              and ticks the engine from A-Frame's loop, which keeps running inside an immersive WebXR session.
 */

export default class AFrameSceneHost {

  private _root           : Object3D | undefined

  private _parent         : Object3D | undefined

  private _onTick         : ((time: number, timeDelta: number) => void) | undefined

  private _container      : HTMLElement

  readonly sceneElement   : HTMLElement & { renderer?: WebGLRenderer }

  private _rig            : HTMLElement & { object3D?: Group }

  constructor(element: HTMLElement) {

    element.innerHTML = ''

    const container = el('div'),
          navInfo = el('div', { class: 'graph-nav-info' }),
          scene = el('a-scene', { embedded: '' }),
          rig = el('a-entity', { position: '0 0 300', 'movement-controls': 'controls: gamepad, touch; fly: true; speed: 7' }),
          camera = el('a-entity', { camera: '', position: '0 0 0', 'look-controls': 'pointerLockEnabled: false', 'wasd-controls': 'fly: true; acceleration: 700' }),
          engine = el('a-entity') as HostedElement

    Object.assign(container.style, { position: 'relative', width: `${window.innerWidth}px`, height: `${window.innerHeight}px` })
    Object.assign(navInfo.style, {
      position: 'absolute', bottom: '5px', width: '100%', textAlign: 'center', color: 'slategrey', opacity: '0.7',
      fontSize: '10px', fontFamily: 'Sans-serif', zIndex: '1000',
    })
    navInfo.textContent = 'Mouse drag: look, gamepad/arrow/wasd keys: move'

    scene.appendChild(el('a-sky', { radius: '3000', color: '#000022' }))

    scene.appendChild(rig)
    rig.appendChild(camera)
    camera.appendChild(el('a-text', { position: '0 -0.3 -1', width: '2', align: 'center', color: 'lavender', value: '' }))
    camera.appendChild(el('a-text', { position: '0 -0.4 -1', width: '1.3', align: 'center', color: 'lavender', value: '' }))

    ;['left', 'right'].forEach((hand: string): void => {
      rig.appendChild(el('a-entity', {
        'laser-controls': `hand: ${hand}; model: false;`,
        raycaster: 'objects: __none__; lineColor: steelblue; lineOpacity: 0.85',
      }))
    })

    scene.appendChild(el('a-entity', { cursor: 'rayOrigin: mouse; mouseCursorStylesEnabled: false', raycaster: 'objects: __none__' }))

    engine.egHost = this
    engine.setAttribute(COMPONENT, '')
    scene.appendChild(engine)

    container.appendChild(navInfo)
    container.appendChild(scene)
    element.appendChild(container)

    this._container = container
    this.sceneElement = scene
    this._rig = rig
  }

  get rig(): Group | undefined { return this._rig.object3D }

  mounted(parent: Object3D): void {
    this._parent = parent
    if (this._root) { parent.add(this._root) }
  }

  ticked(time: number, timeDelta: number): void { this._onTick?.(time, timeDelta) }

  unmounted(): void {
    this._root?.removeFromParent()
    this._parent = undefined
  }

  attach(root: Object3D, onTick: (time: number, timeDelta: number) => void): AFrameSceneHost {
    this._root = root
    this._onTick = onTick
    if (this._parent) { this._parent.add(root) }
    return this
  }

  dispose(): void {
    this._onTick = undefined
    this._root?.removeFromParent()
    this._container.remove()
  }
}
