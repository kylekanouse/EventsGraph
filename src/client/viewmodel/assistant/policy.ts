import type { RiskLevel } from '../../../contract/tools'

export type Decision = 'run' | 'run-undoable' | 'ask'

export type Approval = 'once' | 'always' | 'skip'

/**
 * Policy
 *
 * @description What a tool call may do without asking: reads run, view changes run and can be undone, and anything
 *              consequential waits for the viewer, unless they allowed that tool for the rest of the conversation. A
 *              write is proposed straight away because the viewer agrees to each one on its own card; allowing it
 *              for the conversation is never possible.
 */

export default class Policy {

  private _always: Set<string> = new Set()

  decide(tool: string, risk: RiskLevel): Decision {
    if (risk === 'read') { return 'run' }
    if (risk === 'view') { return 'run-undoable' }
    if (risk === 'write') { return 'run' }
    return this._always.has(tool) ? 'run' : 'ask'
  }

  record(tool: string, approval: Approval): void {
    if (approval === 'always') { this._always.add(tool) }
  }

  allowed(): string[] { return [...this._always] }

  reset(): void { this._always.clear() }
}
