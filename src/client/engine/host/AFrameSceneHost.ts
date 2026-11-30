import 'aframe-extras'
import { Group, Object3D, WebGLRenderer } from 'three'
import { WorldTransform } from '../scene/SceneRenderer'
import Navigation from './Navigation'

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

  private _parts          : { camera: HTMLElement, hands: HTMLElement[], hint: HTMLElement }

  private _navigation     : Navigation | undefined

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

    const hands = ['left', 'right'].map((hand: string): HTMLElement => {
      const controller = el('a-entity', {
        'laser-controls': `hand: ${hand}; model: false;`,
        raycaster: 'objects: __none__; lineColor: steelblue; lineOpacity: 0.85',
      })
      rig.appendChild(controller)
      return controller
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
    this._parts = { camera, hands, hint: navInfo }
  }

  // Built on first use, once the engine that owns the world transform is attached.
  navigation(world: { set(transform: WorldTransform): void, get(): WorldTransform }): Navigation {
    if (!this._navigation) {
      this._navigation = new Navigation({
        scene: this.sceneElement, rig: this._rig as never, camera: this._parts.camera as never, hands: this._parts.hands as never, hint: this._parts.hint,
        setWorld: world.set, world: world.get,
      })
    }
    return this._navigation
  }

  get rig(): Group | undefined { return this._rig.object3D }

  // B and Y on Meta Touch controllers, the menu button on others.
  onMenuButton(cb: () => void): () => void {
    const events = ['bbuttondown', 'ybuttondown', 'menudown']
    const listener = (): void => cb()
    this._parts.hands.forEach((hand) => events.forEach((event) => hand.addEventListener(event, listener)))
    return (): void => { this._parts.hands.forEach((hand) => events.forEach((event) => hand.removeEventListener(event, listener))) }
  }

  // A-Frame also enters this state when it falls back to a fullscreen canvas; the page's DOM is hidden then too.
  onImmersiveChange(cb: (immersive: boolean) => void): () => void {
    const enter = (): void => cb(true), exit = (): void => cb(false)
    this.sceneElement.addEventListener('enter-vr', enter)
    this.sceneElement.addEventListener('exit-vr', exit)
    return (): void => {
      this.sceneElement.removeEventListener('enter-vr', enter)
      this.sceneElement.removeEventListener('exit-vr', exit)
    }
  }

  mounted(parent: Object3D): void {
    this._parent = parent
    if (this._root) { parent.add(this._root) }
  }

  ticked(time: number, timeDelta: number): void {
    this._navigation?.tick()
    this._onTick?.(time, timeDelta)
  }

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
    this._navigation?.dispose()
    this._onTick = undefined
    this._root?.removeFromParent()
    this._container.remove()
  }
}
