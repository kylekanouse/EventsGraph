import { Camera, Ray, Raycaster, Vector2 } from 'three'

export type PointerSourceId = 'mouse' | 'gaze' | 'left' | 'right'

export interface PointerRay {
  source: PointerSourceId
  ray: Ray
}

type Laser = { el: any, hand: PointerSourceId, connected: boolean }

/**
 * AFramePointerSource
 *
 * @description Turns the A-Frame scene's mouse, gaze and laser controllers into rays for picking
 */

export default class AFramePointerSource {

  private _getSceneEl       : () => any

  private _getCamera        : () => Camera

  private _raycaster        : Raycaster                   = new Raycaster()

  private _mouse            : Vector2                     = new Vector2()

  private _mouseTracked     : boolean                     = false

  private _lasers           : Laser[]                     = []

  private _detach           : Array<() => void>           = []

  constructor(getSceneEl: () => any, getCamera: () => Camera) {
    this._getSceneEl = getSceneEl
    this._getCamera  = getCamera
  }

  get isImmersive(): boolean { return !!this._getSceneEl()?.is?.('vr-mode') }

  attach(onSelect: (source: PointerSourceId) => void): AFramePointerSource {

    const onPointerMove = (event: PointerEvent): void => {
      this._mouse.x = (event.clientX / window.innerWidth) * 2 - 1
      this._mouse.y = -(event.clientY / window.innerHeight) * 2 + 1
      this._mouseTracked = true
    }

    window.addEventListener('pointermove', onPointerMove)
    this._detach.push((): void => window.removeEventListener('pointermove', onPointerMove))

    const sceneEl = this._getSceneEl()
    const lasers: any[] = sceneEl ? Array.from(sceneEl.querySelectorAll('[laser-controls]')) : []

    lasers.forEach((el: any): void => {
      const hand: PointerSourceId = (String(el.getAttribute('laser-controls')?.hand ?? el.getAttribute('laser-controls')).includes('left')) ? 'left' : 'right'
      const laser: Laser = { el, hand, connected: false }

      const onConnected = (): void => { laser.connected = true }
      const onDisconnected = (): void => { laser.connected = false }
      const onTrigger = (): void => { if (laser.connected) { onSelect(laser.hand) } }

      el.addEventListener('controllerconnected', onConnected)
      el.addEventListener('controllerdisconnected', onDisconnected)
      el.addEventListener('triggerdown', onTrigger)

      this._detach.push((): void => {
        el.removeEventListener('controllerconnected', onConnected)
        el.removeEventListener('controllerdisconnected', onDisconnected)
        el.removeEventListener('triggerdown', onTrigger)
      })

      this._lasers.push(laser)
    })

    return this
  }

  ray(source: PointerSourceId): Ray | undefined {

    if (source === 'left' || source === 'right') {
      const laser = this._lasers.find((l: Laser) => l.hand === source && l.connected)
      const component = laser?.el.components?.raycaster
      if (!component) { return undefined }
      component.updateOriginDirection()
      return component.raycaster.ray
    }

    if (source === 'mouse' && !this._mouseTracked) { return undefined }

    const camera = this._getCamera()
    if (!camera) { return undefined }

    if (source === 'gaze') {
      // Straight ahead, where the reticle is: the projection may be offset, so the screen's centre is not.
      this._raycaster.camera = camera
      camera.getWorldPosition(this._raycaster.ray.origin)
      camera.getWorldDirection(this._raycaster.ray.direction)
      return this._raycaster.ray
    }

    this._raycaster.setFromCamera(this._mouse, camera)
    return this._raycaster.ray
  }

  // In a headset the lasers point; on a desktop it is the mouse, or the screen centre under pointer lock.
  rays(): PointerRay[] {

    const sources: PointerSourceId[] = this.isImmersive
      ? this._lasers.filter((l: Laser) => l.connected).map((l: Laser) => l.hand)
      : [document.pointerLockElement ? 'gaze' : 'mouse']

    const out: PointerRay[] = []

    sources.forEach((source: PointerSourceId): void => {
      const ray = this.ray(source)
      if (ray) { out.push({ source, ray: ray.clone() }) }
    })

    return out
  }

  dispose(): void {
    this._detach.forEach((fn) => fn())
    this._detach = []
    this._lasers = []
  }
}
