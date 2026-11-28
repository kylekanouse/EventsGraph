import { CanvasTexture, LinearFilter, SRGBColorSpace } from 'three'

export const ATLAS_SIZE: number = 2048,
             ATLAS_CELL: number = 64,
             ATLAS_COLUMNS: number = ATLAS_SIZE / ATLAS_CELL,
             ATLAS_CELLS: number = ATLAS_COLUMNS * ATLAS_COLUMNS

type Cell = { index: number, state: 'loading' | 'ready' | 'failed' }

/**
 * IconAtlas
 *
 * @description Packs icon images into one texture; each URL is loaded once
 */

export default class IconAtlas {

  private _texture        : CanvasTexture | undefined

  private _context        : CanvasRenderingContext2D | null = null

  private _created        : boolean                         = false

  private _cells          : Map<string, Cell>               = new Map()

  private _next           : number                          = 0

  private _onChange       : () => void

  constructor(onChange: () => void) {
    this._onChange = onChange
  }

  get texture(): CanvasTexture | undefined { return this._texture }

  // Created on first use, so scenes without icons never allocate the canvas.
  private _create(): void {

    this._created = true

    const canvas = (typeof document !== 'undefined') ? document.createElement('canvas') : undefined
    if (!canvas) { return }

    canvas.width = ATLAS_SIZE
    canvas.height = ATLAS_SIZE
    try { this._context = canvas.getContext('2d') } catch { this._context = null }
    if (!this._context) { return }

    this._texture = new CanvasTexture(canvas)
    this._texture.colorSpace = SRGBColorSpace
    this._texture.minFilter = LinearFilter
    this._texture.generateMipmaps = false
  }

  private _load(url: string, cell: Cell): void {

    const image = new Image()
    // Without CORS approval the image would taint the canvas and the whole atlas would fail to upload.
    image.crossOrigin = 'anonymous'

    image.onload = (): void => {
      const context = this._context
      if (!context || !this._texture) { cell.state = 'failed'; this._onChange(); return }
      const x = (cell.index % ATLAS_COLUMNS) * ATLAS_CELL,
            y = Math.floor(cell.index / ATLAS_COLUMNS) * ATLAS_CELL
      context.clearRect(x, y, ATLAS_CELL, ATLAS_CELL)
      context.drawImage(image, x, y, ATLAS_CELL, ATLAS_CELL)
      this._texture.needsUpdate = true
      cell.state = 'ready'
      this._onChange()
    }

    image.onerror = (): void => { cell.state = 'failed'; this._onChange() }

    image.src = url
  }

  // The cell for a URL, starting its load on first use; undefined when the atlas is full or the image failed.
  cell(url: string): Cell | undefined {

    let cell = this._cells.get(url)

    if (!cell) {
      if (!this._created) { this._create() }
      if (!this._texture || this._next >= ATLAS_CELLS) { return undefined }
      cell = { index: this._next++, state: 'loading' }
      this._cells.set(url, cell)
      this._load(url, cell)
    }

    return (cell.state === 'failed') ? undefined : cell
  }

  uv(index: number, out: Float32Array, offset: number): void {
    const scale = 1 / ATLAS_COLUMNS,
          column = index % ATLAS_COLUMNS,
          row = Math.floor(index / ATLAS_COLUMNS)
    out[offset] = column * scale
    out[offset + 1] = 1 - (row + 1) * scale
    out[offset + 2] = scale
    out[offset + 3] = scale
  }

  dispose(): void {
    this._texture?.dispose()
    this._cells.clear()
  }
}
