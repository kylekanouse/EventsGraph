import { Camera, Object3D, Vector3 } from 'three'
import { DetailsDocument } from '../../../contract'
import type { SceneRenderer } from '../../engine/scene/SceneRenderer'
import Selection from '../../viewmodel/Selection'
import { EntityDetails, HoverSummary } from '../../viewmodel/EntityDetails'
import { cameraYawOf, placePanel } from '../../viewmodel/placement'
import { EntityRef, isNodeRef, sameRef } from '../../viewmodel/refs'
import { Store } from '../../viewmodel/store'
import { ActionsState } from '../../viewmodel/actions'
import { LayerCommand, PanelRow } from '../../viewmodel/paging'
import DetailsPanel from './DetailsPanel'
import HoverTag from './HoverTag'

const HOVER_DELAY_MS = 300, HOVER_HIDE_MS = 4000

export interface HeadsetDeps {
  renderer: Pick<SceneRenderer, 'node'>
  selection: Selection
  changes: Store<{ version: number }>
  actions: { store: Store<ActionsState>, describe(ref: EntityRef): void, run(action: string, ref: EntityRef): Promise<DetailsDocument | undefined> }
  details(ref: EntityRef): EntityDetails
  hover(ref: EntityRef): HoverSummary | undefined
  step(by: 1 | -1): void
  navigate(url: string): void
  isImmersive(): boolean
  camera(): Camera | undefined
  // The panel rides on the camera rig, so moving the viewer to a node does not leave it behind.
  rig(): Object3D | undefined
  world(): Object3D | undefined
  layers: { rows(): PanelRow[], run(command: LayerCommand): void, subscribe(listener: () => void): () => void }
  onMenu(listener: () => void): () => void
}

/**
 * HeadsetController
 *
 * @description The headset renderer's driver: in an immersive session the trigger's selection opens the details
 *              panel by the node, hover shows a tag, and values update in place as the scene changes. A controller's
 *              menu button opens the panel's Layers page, and closes it again. Outside a session it shows nothing;
 *              the desktop HUD covers that case.
 */

export default class HeadsetController {

  private _deps: HeadsetDeps

  private _panel: DetailsPanel

  private _tag: HoverTag = new HoverTag()

  private _off: Array<() => void>

  private _hoverTimer: ReturnType<typeof setTimeout> | undefined

  private _hideTimer: ReturnType<typeof setTimeout> | undefined

  private _scratch: Vector3 = new Vector3()

  private _wasImmersive: boolean = false

  constructor(deps: HeadsetDeps) {
    this._deps = deps
    this._panel = new DetailsPanel({
      select: (ref) => deps.selection.select(ref),
      step: (by) => deps.step(by),
      close: () => deps.selection.clear(),
      navigate: (url) => deps.navigate(url),
      run: (action) => {
        const ref = deps.selection.state.selected
        return ref ? deps.actions.run(action, ref) : Promise.resolve(undefined)
      },
      layers: (command) => deps.layers.run(command),
    })
    this._off = [
      deps.selection.subscribe(() => this._sync()),
      deps.changes.subscribe(() => this._refresh()),
      deps.actions.store.subscribe(() => this._refresh()),
      deps.layers.subscribe(() => this._refreshLayers()),
      deps.onMenu(() => this._menu()),
    ]
  }

  private _cameraPosition(): Vector3 | undefined { return this._deps.camera()?.getWorldPosition(this._scratch) }

  // In the rig's own coordinates, where the panel lives.
  private _onRig(world: Vector3): Vector3 {
    const rig = this._deps.rig()
    return rig ? rig.worldToLocal(world.clone()) : world.clone()
  }

  private _attach(): void {
    const rig = this._deps.rig(), world = this._deps.world()
    if (rig && this._panel.group.parent !== rig) { rig.add(this._panel.group) }
    if (world && this._tag.group.parent !== world) { world.add(this._tag.group) }
  }

  private _extra(ref: EntityRef): DetailsDocument | undefined {
    const key = isNodeRef(ref) ? 'node:' + ref.node : `link:${ref.link.source}→${ref.link.target}`
    return this._deps.actions.store.get().described[key]?.details
  }

  // Opens the panel by the selected node; an open panel stays where it is when the selection moves on.
  private _sync(): void {
    if (!this._deps.isImmersive()) { return }
    this._attach()
    const { selected, hovered } = this._deps.selection.state
    this._hover(hovered, selected)
    if (!selected) { this._panel.close(); return }
    this._deps.actions.describe(selected)
    const details = this._deps.details(selected)
    if (this._panel.isOpen) { this._panel.show(details, this._extra(selected)); return }
    const camera = this._deps.camera(), cameraWorld = this._cameraPosition()
    if (!camera || !cameraWorld) { return }
    const anchorId = isNodeRef(selected) ? selected.node : selected.link.source
    const handle = this._deps.renderer.node(anchorId)
    const direction = camera.getWorldDirection(new Vector3())
    const nodeWorld = handle?.position() ?? cameraWorld.clone().addScaledVector(direction, 2)
    const cameraAt = this._onRig(cameraWorld), node = this._onRig(nodeWorld)
    const ahead = this._onRig(cameraWorld.clone().add(direction)).sub(cameraAt)
    this._panel.open(details, this._extra(selected), placePanel(cameraAt, cameraYawOf(ahead), node, handle?.radius() ?? 0))
  }

  private _hover(hovered: EntityRef | undefined, selected: EntityRef | undefined): void {
    clearTimeout(this._hoverTimer)
    if (!hovered || sameRef(hovered, selected) || !isNodeRef(hovered)) { this._tag.hide(); return }
    this._hoverTimer = setTimeout(() => {
      const summary = this._deps.hover(hovered), handle = this._deps.renderer.node(hovered.node), camera = this._cameraPosition()
      const position = handle?.position()
      if (!summary || !position || !camera) { return }
      this._tag.show(summary, position, handle?.radius() ?? 1, camera)
      clearTimeout(this._hideTimer)
      this._hideTimer = setTimeout(() => this._tag.hide(), HOVER_HIDE_MS)
    }, HOVER_DELAY_MS)
  }

  private _refresh(): void {
    const selected = this._deps.selection.state.selected
    this._refreshLayers()
    if (this._panel.isOpen && selected) { this._panel.show(this._deps.details(selected), this._extra(selected)) }
  }

  private _refreshLayers(): void {
    if (this._panel.isOpen) { this._panel.setLayers(this._deps.layers.rows()) }
  }

  // Opens the Layers page in front of the viewer, or turns an open panel to it; on the Layers page, closes.
  private _menu(): void {
    if (!this._deps.isImmersive()) { return }
    this._attach()
    if (this._panel.onLayers) { this._panel.close(); return }
    this._panel.setLayers(this._deps.layers.rows())
    const camera = this._deps.camera(), cameraWorld = this._cameraPosition()
    if (!camera || !cameraWorld) { return }
    const direction = camera.getWorldDirection(new Vector3())
    const cameraAt = this._onRig(cameraWorld), ahead = this._onRig(cameraWorld.clone().add(direction)).sub(cameraAt)
    const front = this._onRig(cameraWorld.clone().addScaledVector(direction, 1.2).add(new Vector3(0, -0.3, 0)))
    this._panel.openLayers(placePanel(cameraAt, cameraYawOf(ahead), front, 0))
  }

  // Called every frame: only the panel's yaw follows the viewer; leaving the immersive session closes everything.
  update(): void {
    const immersive = this._deps.isImmersive()
    if (immersive !== this._wasImmersive) {
      this._wasImmersive = immersive
      if (immersive) { this._sync() } else { this._panel.close(); this._tag.hide() }
    }
    const camera = this._panel.isOpen ? this._cameraPosition() : undefined
    if (camera) { this._panel.faceViewer(this._onRig(camera)) }
  }

  dispose(): void {
    this._off.forEach((off) => off())
    clearTimeout(this._hoverTimer)
    clearTimeout(this._hideTimer)
    this._panel.close()
    this._panel.group.removeFromParent()
    this._tag.group.removeFromParent()
  }
}
