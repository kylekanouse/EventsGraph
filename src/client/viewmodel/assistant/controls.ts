import type { EntityRef } from '../refs'
import type { Store } from '../store'
import type { AskOptions, AssistantState } from './Conversation'
import type { ProviderOption } from './ports'
import type { Preset } from './presets'

export interface ProvidersState {
  loading: boolean
  options: ProviderOption[]
  // The option the viewer last used, offered first.
  preferred?: string
}

// What renderers may ask of the assistant.
export interface AssistantControls {
  store: Store<AssistantState>
  providers: Store<ProvidersState>
  refreshProviders(): Promise<void>
  connect(optionId: string, credential?: { value: string, remember: boolean }): boolean
  disconnect(): void
  ask(question: string, options?: AskOptions): void
  approve(callId: string, always?: boolean): void
  decline(callId: string): void
  undo(callId: string): void
  cancel(): void
  reset(): void
  setThinking(thinking: boolean): void
  presets(): Preset[]
  // Asks for the assistant to be shown, and asks a preset question when given one.
  open(preset?: Preset): void
  // A citation's entity, selected and brought into view.
  show(ref: EntityRef): void
}
