import { EncodingProfile, Message, MessageSchema } from '../../contract'
import { SceneRenderer } from '../engine/scene/SceneRenderer'
import { createProfileEncoding } from '../encoding/encode'
import { createDefaultEncoding } from '../engine/render/defaultEncoding'

export interface FeedProgress {
  hideLoader(): void
  updateProgress(progress: number): void
  // Called before data reaches an empty scene.
  firstData(): void
}

/**
 * SceneFeed
 *
 * @description Applies the current feed's messages to the scene: graphs and activities to the renderer, progress,
 *              completion and errors to the loader. Messages outside the contract are dropped.
 */

export default class SceneFeed {

  private _renderer       : SceneRenderer

  private _progress       : FeedProgress

  constructor(renderer: SceneRenderer, progress: FeedProgress) {
    this._renderer  = renderer
    this._progress  = progress
  }

  // Without a profile the scene uses the default look.
  setEncodingProfile(profile?: EncodingProfile): void {
    this._renderer.setEncoding(profile ? createProfileEncoding(profile) : createDefaultEncoding())
  }

  private _beforeData(): void {
    if (this._renderer.size === 0) { this._progress.firstData() }
    this._progress.hideLoader()
  }

  apply(message: Message): void {

    const checked = MessageSchema.safeParse(message)
    if (!checked.success) {
      console.warn('SceneFeed | message outside the contract ignored', checked.error.issues)
      return
    }

    const valid = checked.data

    switch (valid.type) {
      case 'snapshot':
        this._beforeData()
        this._renderer.applySnapshot({ feed: valid.feed, seq: valid.seq, nodes: valid.graph.nodes, links: valid.graph.links })
        break
      case 'delta': {
        this._beforeData()
        const result = this._renderer.applyDelta({ feed: valid.feed, seq: valid.seq, ...valid.delta })
        if (!result.ok) { console.warn('SceneFeed | delta rejected: ' + result.reason) }
        break
      }
      case 'activity':
        this._renderer.emitActivity(valid.activity)
        break
      case 'progress':
        this._progress.updateProgress(valid.progress)
        break
      case 'complete':
        this._progress.hideLoader()
        break
      case 'error':
        console.warn(`SceneFeed | feed ${valid.feed} error ${valid.code}: ${valid.message}`)
        this._progress.hideLoader()
        break
    }
  }
}
