export interface BudgetLimits {
  turn: { modelCalls: number, toolCalls: number, outputTokens: number }
  conversation: { turns: number, modelCalls: number, outputTokens: number }
}

export const DEFAULT_BUDGET: BudgetLimits = {
  turn: { modelCalls: 6, toolCalls: 8, outputTokens: 4000 },
  conversation: { turns: 40, modelCalls: 200, outputTokens: 60000 },
}

interface Counters {
  modelCalls: number
  toolCalls: number
  outputTokens: number
}

const zero = (): Counters => ({ modelCalls: 0, toolCalls: 0, outputTokens: 0 })

/**
 * Budget
 *
 * @description Limits per turn and per conversation. Each check answers why it stops, so a turn can end with a
 *              reason the viewer sees.
 */

export default class Budget {

  readonly limits: BudgetLimits

  private _turn: Counters = zero()

  private _all: Counters & { turns: number } = { ...zero(), turns: 0 }

  constructor(limits: BudgetLimits = DEFAULT_BUDGET) { this.limits = limits }

  startTurn(): string | undefined {
    if (this._all.turns >= this.limits.conversation.turns) { return `this conversation reached its limit of ${this.limits.conversation.turns} questions; reset it to go on` }
    if (this._all.outputTokens >= this.limits.conversation.outputTokens) { return 'this conversation used its output token budget; reset it to go on' }
    this._turn = zero()
    this._all.turns++
    return undefined
  }

  modelCall(): string | undefined {
    if (this._turn.modelCalls >= this.limits.turn.modelCalls) { return `the answer needed more than ${this.limits.turn.modelCalls} model calls` }
    if (this._all.modelCalls >= this.limits.conversation.modelCalls) { return 'this conversation used its model call budget' }
    if (this._turn.outputTokens >= this.limits.turn.outputTokens) { return `the answer went over ${this.limits.turn.outputTokens} output tokens` }
    this._turn.modelCalls++
    this._all.modelCalls++
    return undefined
  }

  toolCall(): string | undefined {
    if (this._turn.toolCalls >= this.limits.turn.toolCalls) { return `the answer needed more than ${this.limits.turn.toolCalls} tool calls` }
    this._turn.toolCalls++
    return undefined
  }

  output(tokens: number): void {
    this._turn.outputTokens += tokens
    this._all.outputTokens += tokens
  }

  // The turn's output allowance left, for the next model call's maximum.
  remainingOutput(): number { return Math.max(1, this.limits.turn.outputTokens - this._turn.outputTokens) }

  reset(): void {
    this._turn = zero()
    this._all = { ...zero(), turns: 0 }
  }
}
