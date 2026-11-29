import { Scene, Camera, WebGLRenderer, Group } from 'three'
import { getCamera, getScene } from "./Utils"

export interface SceneHost {
  readonly rig: Group | undefined
  readonly sceneElement: HTMLElement & { renderer?: WebGLRenderer }
}

/**
 * SceneManager
 *
 * @description Access to the scene, camera, camera rig and renderer the host built
 */

export default class SceneManager {

  private _host: SceneHost

  private _renderer: WebGLRenderer | undefined

  constructor(host: SceneHost) {
    this._host = host
  }

  get scene(): Scene { return getScene() }

  get camera(): Camera { return getCamera() }

  get cameraGroup(): Group { return this._host.rig as Group }

  get renderer(): WebGLRenderer | undefined { return this._renderer }

  initScene(): SceneManager {

    // A-Frame creates its renderer when the scene element attaches; renderstart covers a scene not attached yet.
    const sceneElement = this._host.sceneElement
    const capture = (): void => { if (sceneElement.renderer) { this._capture(sceneElement.renderer) } }
    if (sceneElement.renderer) { capture() } else { sceneElement.addEventListener('renderstart', capture, { once: true }) }

    return this
  }

  private _capture(renderer: WebGLRenderer): void {
    if (!this._renderer) {
      this._renderer = renderer
      this._renderer.xr.enabled = true
    }
  }
}
