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

// OpenRouter with the viewer's own key: signed in through OpenRouter, or pasted.
export interface OpenRouterControls {
  hasKey(): boolean
  setKey(key: string, remember: boolean): void
  forget(): void
  // Leaves the page for OpenRouter's sign-in; the page opens again with the key.
  signIn(options: { limit?: number, remember: boolean }): Promise<void>
  models(): Promise<Array<{ id: string, name: string }>>
  connect(model: string): boolean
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
  openRouter: OpenRouterControls
}
