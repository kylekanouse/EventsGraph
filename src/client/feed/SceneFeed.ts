import { EncodingProfile, Message, MessageSchema } from '../../contract'
import { ChangeSet, Id, SceneEncoding, SceneNode, SceneRenderer } from '../engine/scene/SceneRenderer'
import { createProfileEncoding } from '../encoding/encode'
import { createDefaultEncoding } from '../engine/render/defaultEncoding'
import { semanticEncoding } from '../encoding/semanticEncoding'
import Semantics from '../viewmodel/Semantics'

export interface FeedProgress {
  hideLoader(): void
  updateProgress(progress: number): void
  // Called before data reaches an empty scene.
  firstData(): void
}

export interface FeedOutcome {
  changes?: ChangeSet
  // Why the scene refused a delta.
  rejected?: string
  // Each upserted or removed node as it was before the delta; only for observers that ask.
  previous?: ReadonlyMap<Id, Readonly<SceneNode>>
}

export interface FeedObserver {
  wantsPrevious?: boolean
  onMessage(message: Message, outcome: FeedOutcome): void
  onInvalid?(reason: string): void
}

/**
 * SceneFeed
 *
 * @description Applies the current feed's messages to the scene: graphs and activities to the renderer, progress,
 *              completion and errors to the loader, and every message to its observers. Messages outside the
 *              contract are dropped and reported to observers.
 */

export default class SceneFeed {

  private _renderer       : SceneRenderer

  private _progress       : FeedProgress

  private _observers      : Set<FeedObserver>       = new Set()

  constructor(renderer: SceneRenderer, progress: FeedProgress) {
    this._renderer  = renderer
    this._progress  = progress
  }

  // Without a profile the scene uses the default look; resolved meaning adds health rings and error glyphs.
  setEncoding(profile?: EncodingProfile, semantics: Semantics = Semantics.empty): SceneEncoding {
    const encoding = semanticEncoding(profile ? createProfileEncoding(profile) : createDefaultEncoding(), semantics)
    this._renderer.setEncoding(encoding)
    return encoding
  }

  observe(observer: FeedObserver): () => void {
    this._observers.add(observer)
    return (): void => { this._observers.delete(observer) }
  }

  private _previous(nodes: ReadonlyArray<{ id: Id }> | undefined): Map<Id, Readonly<SceneNode>> | undefined {
    if (![...this._observers].some((observer) => observer.wantsPrevious)) { return undefined }
    const previous = new Map<Id, Readonly<SceneNode>>()
    for (const { id } of nodes || []) {
      const record = this._renderer.record(id)
      if (record) { previous.set(id, record) }
    }
    return previous
  }

  private _notify(message: Message, outcome: FeedOutcome): void {
    this._observers.forEach((observer) => observer.onMessage(message, outcome))
  }

  private _beforeData(): void {
    if (this._renderer.size === 0) { this._progress.firstData() }
    this._progress.hideLoader()
  }

  apply(message: Message): void {

    const checked = MessageSchema.safeParse(message)
    if (!checked.success) {
      const reason = checked.error.issues.slice(0, 3).map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; ')
      this._observers.forEach((observer) => observer.onInvalid?.(reason))
      return
    }

    const valid = checked.data
    let outcome: FeedOutcome = {}

    switch (valid.type) {
      case 'snapshot':
        this._beforeData()
        this._renderer.applySnapshot({ feed: valid.feed, seq: valid.seq, nodes: valid.graph.nodes, links: valid.graph.links })
        break
      case 'delta': {
        this._beforeData()
        const previous = this._previous([...(valid.delta.upsertNodes || []), ...(valid.delta.removeNodes || []).map((id) => ({ id }))])
        const result = this._renderer.applyDelta({ feed: valid.feed, seq: valid.seq, ...valid.delta })
        outcome = result.ok ? { changes: result.changes, previous } : { rejected: result.reason }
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
        this._progress.hideLoader()
        break
    }

    this._notify(valid, outcome)
  }
}
