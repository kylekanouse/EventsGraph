import { Group } from 'three'
import ThreeMeshUI from 'three-mesh-ui'
import { DetailsDocument } from '../../../contract'
import { EntityDetails } from '../../viewmodel/EntityDetails'
import { HEADSET_TABS, HeadsetPages, HeadsetTab, LayerCommand, PanelRow, ROWS_PER_PAGE, TAB_LABELS, pagesOf, tabsWithContent } from '../../viewmodel/paging'
import { PanelPlacement, Point, faceYaw } from '../../viewmodel/placement'
import { EntityRef, sameRef } from '../../viewmodel/refs'
import { FONT, MUTED, PANEL_BG, PanelButton, TEXT, button, clip, onStage } from './ui'

const WIDTH = 0.7, ROW_HEIGHT = 0.052, ROW_CHARS = 52

export interface PanelIntents {
  select(ref: EntityRef): void
  step(by: 1 | -1): void
  close(): void
  navigate(url: string): void
  run(action: string): Promise<DetailsDocument | undefined>
  layers(command: LayerCommand): void
}

/**
 * DetailsPanel
 *
 * @description The headset's tabbed panel: the same EntityDetails as the desktop, in tabs of at most six rows, with
 *              previous, close and next, and a Layers page, which it also opens on alone when nothing is selected.
 *              Its layout is built once; values are rewritten in place, so it never reflows while the viewer reads
 *              it. Where it stands is fixed while it is open; only its yaw follows the viewer.
 */

export default class DetailsPanel {

  readonly group: Group = new Group()

  private _root: any

  private _title: any

  private _subtitle: any

  private _tabs: PanelButton[]

  private _rows: PanelButton[]

  private _footer: PanelButton[]

  private _status: any

  private _intents: PanelIntents

  private _details: EntityDetails | undefined

  private _pages: HeadsetPages | undefined

  private _extra: DetailsDocument | undefined

  private _layers: PanelRow[] = []

  private _tab: HeadsetTab = 'summary'

  private _page: number = 0

  private _open: boolean = false

  constructor(intents: PanelIntents) {

    this._intents = intents
    this.group.name = 'eg-headset-panel'
    this.group.visible = false

    this._root = new ThreeMeshUI.Block({
      width: WIDTH, height: 0.07 + 0.065 + ROWS_PER_PAGE * (ROW_HEIGHT + 0.006) + 0.065 + 0.04, padding: 0.012, borderRadius: 0.02,
      justifyContent: 'start', alignItems: 'stretch', contentDirection: 'column',
      fontFamily: FONT.family, fontTexture: FONT.texture, fontSize: 0.022, fontColor: TEXT, backgroundColor: PANEL_BG, backgroundOpacity: 1,
    })

    const header = new ThreeMeshUI.Block({ width: WIDTH - 0.024, height: 0.07, justifyContent: 'center', alignItems: 'start', textAlign: 'left', backgroundOpacity: 0 })
    this._title = new ThreeMeshUI.Text({ content: '', fontSize: 0.032 })
    this._subtitle = new ThreeMeshUI.Text({ content: '', fontSize: 0.02, fontColor: MUTED })
    header.add(this._title, this._subtitle)

    const tabRow = new ThreeMeshUI.Block({ width: WIDTH - 0.024, height: 0.065, contentDirection: 'row', justifyContent: 'start', backgroundOpacity: 0 })
    this._tabs = HEADSET_TABS.map((tab) => button(`eg-headset-tab-${tab}`, TAB_LABELS[tab], (WIDTH - 0.06) / HEADSET_TABS.length, 0.05, () => this._choose(tab), 0.016))
    this._tabs.forEach(({ block }) => tabRow.add(block))

    const rows = new ThreeMeshUI.Block({ width: WIDTH - 0.024, height: ROWS_PER_PAGE * (ROW_HEIGHT + 0.006), contentDirection: 'column', justifyContent: 'start', backgroundOpacity: 0 })
    this._rows = Array.from({ length: ROWS_PER_PAGE }, (_, i) => button(`eg-headset-row-${i}`, '', WIDTH - 0.04, ROW_HEIGHT, () => void this._chooseRow(i)))
    this._rows.forEach(({ block }) => rows.add(block))

    const footer = new ThreeMeshUI.Block({ width: WIDTH - 0.024, height: 0.065, contentDirection: 'row', justifyContent: 'space-between', backgroundOpacity: 0 })
    this._footer = [
      button('eg-headset-prev', 'Prev', 0.13, 0.05, () => this._intents.step(-1)),
      button('eg-headset-page', 'Page 1/1', 0.15, 0.05, () => this._turn()),
      button('eg-headset-close', 'Close', 0.13, 0.05, () => this._details ? this._intents.close() : this.close()),
      button('eg-headset-next', 'Next', 0.13, 0.05, () => this._intents.step(1)),
    ]
    this._footer.forEach(({ block }) => footer.add(block))

    const status = new ThreeMeshUI.Block({ width: WIDTH - 0.024, height: 0.04, justifyContent: 'center', alignItems: 'start', backgroundOpacity: 0 })
    this._status = new ThreeMeshUI.Text({ content: '', fontSize: 0.018, fontColor: MUTED })
    status.add(this._status)

    this._root.add(header, tabRow, rows, footer, status)
    this.group.add(this._root)
  }

  get isOpen(): boolean { return this._open }

  get ref(): EntityRef | undefined { return this._details?.ref }

  get onLayers(): boolean { return this._open && this._tab === 'layers' }

  private get _buttons(): PanelButton[] { return [...this._tabs, ...this._rows, ...this._footer] }

  private _place(placement: PanelPlacement): void {
    this.group.position.set(placement.position.x, placement.position.y, placement.position.z)
    this.group.scale.setScalar(placement.scale)
    this.group.rotation.set(0, placement.yaw, 0)
    if (!this._open) { onStage(this._buttons, true) }
    this._open = true
    this.group.visible = true
  }

  open(details: EntityDetails, extra: DetailsDocument | undefined, placement: PanelPlacement): void {
    this._place(placement)
    this.show(details, extra)
  }

  // Opens on the Layers page, placed where given when the panel is closed.
  openLayers(placement: PanelPlacement): void {
    if (!this._open) {
      this._place(placement)
      this._details = undefined
      this._extra = undefined
    }
    this._tab = 'layers'
    this._page = 0
    this._pages = pagesOf(this._details, this._extra, this._layers)
    this._render()
  }

  setLayers(rows: PanelRow[]): void {
    this._layers = rows
    this._pages = pagesOf(this._details, this._extra, rows)
    if (this._open) { this._render() }
  }

  // A different entity starts on its summary; the same one keeps its tab and page.
  show(details: EntityDetails, extra: DetailsDocument | undefined): void {
    if (!this._details || !sameRef(this._details.ref, details.ref)) { this._tab = 'summary'; this._page = 0; this._extra = undefined }
    this._details = details
    if (extra) { this._extra = extra }
    this._pages = pagesOf(details, this._extra, this._layers)
    this._render()
  }

  close(): void {
    if (!this._open) { return }
    onStage(this._buttons, false)
    this._open = false
    this.group.visible = false
    this._details = undefined
  }

  note(text: string): void { this._status.set({ content: clip(text, 60) }) }

  faceViewer(camera: Point): void {
    if (this._open) { this.group.rotation.y = faceYaw(this.group.position, camera) }
  }

  private _choose(tab: HeadsetTab): void {
    if (!this._pages || !tabsWithContent(this._pages).includes(tab)) { return }
    this._tab = tab
    this._page = 0
    this._render()
  }

  private _turn(): void {
    if (!this._pages) { return }
    this._page = (this._page + 1) % this._pages[this._tab].length
    this._render()
  }

  private _row(i: number): PanelRow | undefined { return this._pages?.[this._tab][this._page]?.[i] }

  private async _chooseRow(i: number): Promise<void> {
    const row = this._row(i)
    if (!row) { return }
    if (row.select) { this._intents.select(row.select); return }
    if (row.command) { this._intents.layers(row.command); return }
    if (!row.action) { return }
    if (row.action.effect === 'navigate' && row.action.url) { this._intents.navigate(row.action.url); this.note(`Opened ${row.action.label} in the browser`); return }
    this.note(`Asking the source: ${row.action.label}...`)
    const document = await this._intents.run(row.action.id)
    if (document && this._details) {
      this._extra = document
      this._pages = pagesOf(this._details, document, this._layers)
      this._tab = 'actions'
      this._page = this._pages.actions.length - 1
      this._render()
    }
    this.note(document ? `${row.action.label}: answered` : `${row.action.label}: done`)
  }

  private _render(): void {
    const details = this._details, pages = this._pages
    if (!pages) { return }
    this._page = Math.min(this._page, pages[this._tab].length - 1)
    const available = tabsWithContent(pages)
    if (!available.includes(this._tab)) { this._tab = available[0] ?? 'summary'; this._page = 0 }
    this._title.set({ content: details ? clip(details.removed ? `${details.header.title} (removed)` : details.header.title, 34) + '\n' : 'Layers\n' })
    this._subtitle.set({ content: details ? clip([details.header.kindLabel, details.header.id].filter(Boolean).join(' - '), 60) : 'What the scene shows' })
    this._tabs.forEach((tab, i) => tab.setLabel(available.includes(HEADSET_TABS[i]) ? (HEADSET_TABS[i] === this._tab ? `[${TAB_LABELS[HEADSET_TABS[i]]}]` : TAB_LABELS[HEADSET_TABS[i]]) : ' '))
    this._rows.forEach((row, i) => {
      const content = this._row(i)
      row.setLabel(content ? clip(`${content.label}:  ${content.value}${content.select || content.action || content.command ? '  (choose)' : ''}`, ROW_CHARS) : ' ')
    })
    this._footer[1].setLabel(`Page ${this._page + 1}/${pages[this._tab].length}`)
  }
}
