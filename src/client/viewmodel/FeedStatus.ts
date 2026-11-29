import { FeedEnded, FeedHealth, FeedRejected, Message, OpenFeedAnswer, OpenFeedRequest } from '../../contract'
import { Scheduler, Store, createStore, createThrottle, realScheduler } from './store'

export type FeedPhase = 'idle' | 'opening' | 'loading' | 'live' | 'loaded' | 'failed' | 'closed'

export interface Toast {
  id: number
  severity: 'error' | 'warning' | 'info'
  text: string
  // Offers to open the last request again.
  retry?: boolean
}

export interface FeedTitle {
  oracle: string
  context: string
}

export interface FeedStatusState {
  phase: FeedPhase
  request?: OpenFeedRequest
  title?: FeedTitle
  streamable?: boolean
  progress?: number
  reason?: string
  health?: FeedHealth
  // Problems the viewer saw itself: messages outside the contract, deltas the scene refused, payloads the server refused.
  local: number
  // Every problem with the feed's payloads so far, from the server's health and the viewer's own count.
  warnings: number
  toasts: Toast[]
}

const PUBLISH_MS: number = 250

const MAX_TOASTS: number = 4

const IDLE: FeedStatusState = { phase: 'idle', local: 0, warnings: 0, toasts: [] }

/**
 * FeedStatus
 *
 * @description What is loaded and whether it is healthy: the feed's lifecycle from open to end, its progress, the
 *              server's health counts, and failures and notes to tell the viewer about. Lifecycle changes publish at once;
 *              progress and health at most four times a second.
 */

export default class FeedStatus {

  readonly store: Store<FeedStatusState> = createStore<FeedStatusState>(IDLE)

  private _state: FeedStatusState = IDLE

  private _nextToast: number = 1

  private _throttle: ReturnType<typeof createThrottle>

  constructor(scheduler: Scheduler = realScheduler) {
    this._throttle = createThrottle(() => this.store.set(this._state), PUBLISH_MS, scheduler)
  }

  get state(): FeedStatusState { return this._state }

  private _change(patch: Partial<FeedStatusState>, now: boolean): void {
    const next = { ...this._state, ...patch }
    next.warnings = next.local + (next.health ? next.health.invalid + next.health.rateLimited + next.health.rejected : 0)
    this._state = next
    if (now) { this._throttle.flush() } else { this._throttle.mark() }
  }

  private _toast(severity: Toast['severity'], text: string, retry: boolean): Toast[] {
    return [...this._state.toasts, { id: this._nextToast++, severity, text, ...(retry ? { retry } : {}) }].slice(-MAX_TOASTS)
  }

  opening(request: OpenFeedRequest, title?: FeedTitle, streamable?: boolean): void {
    this._state = { ...IDLE, toasts: this._state.toasts }
    this._change({ phase: 'opening', request, title, streamable }, true)
  }

  // Labels and whether the context streams may be known only once the manifests are read.
  describe(title: FeedTitle, streamable?: boolean): void {
    const phase = (this._state.phase === 'loading' && streamable === true) ? 'live' : this._state.phase
    this._change({ title, streamable, phase }, true)
  }

  opened(answer: OpenFeedAnswer): void {
    if (answer.ok) { return }
    const what = this._state.title ? `${this._state.title.oracle} › ${this._state.title.context}` : 'the feed'
    this._change({ phase: 'failed', reason: answer.reason, toasts: this._toast('error', `Could not open ${what}: ${answer.reason}`, true) }, true)
  }

  message(message: Message, outcome: { rejected?: string } = {}): void {
    const local = this._state.local + (outcome.rejected ? 1 : 0)
    switch (message.type) {
      case 'snapshot':
        this._change({ phase: this._state.streamable === false ? 'loading' : 'live', local }, true)
        break
      case 'delta':
      case 'activity':
        if (this._state.phase === 'opening') { this._change({ phase: this._state.streamable === false ? 'loading' : 'live', local }, true) } else { this._change({ local }, !!outcome.rejected) }
        break
      case 'progress':
        this._change({ phase: this._state.phase === 'live' ? 'live' : 'loading', progress: message.progress }, this._state.phase !== 'loading')
        break
      case 'complete':
        this._change({ phase: 'loaded', progress: undefined }, true)
        break
      case 'error':
        this._change({ phase: 'failed', reason: `${message.message} (${message.code})` }, true)
        break
    }
  }

  invalid(): void { this._change({ local: this._state.local + 1 }, false) }

  rejected(_rejected: FeedRejected): void { this._change({ local: this._state.local + 1 }, false) }

  health(health: FeedHealth): void { this._change({ health }, false) }

  ended(ended: FeedEnded): void {
    if (ended.status === 'completed') { this._change({ phase: 'loaded', progress: undefined }, true); return }
    if (ended.status === 'closed') { this._change({ phase: 'closed' }, true); return }
    const reason = ended.reason ?? this._state.reason ?? 'the source stopped'
    this._change({ phase: 'failed', reason, toasts: this._toast('error', `The feed failed: ${reason}`, true) }, true)
  }

  // A short-lived note, such as what an action did; failures of the feed itself use the lifecycle methods.
  notify(severity: Toast['severity'], text: string): number {
    const toasts = this._toast(severity, text, false)
    this._change({ toasts }, true)
    return toasts[toasts.length - 1].id
  }

  dismiss(id: number): void {
    this._change({ toasts: this._state.toasts.filter((toast) => toast.id !== id) }, true)
  }

  dispose(): void { this._throttle.dispose() }
}
