import type { UndoRecord } from './ports'

/**
 * ViewHistory
 *
 * @description The view changes the assistant made, newest last, each with how to undo it. Undoing one returns the
 *              view to how it was before that change, so later changes go with it.
 */

export default class ViewHistory {

  private _records: UndoRecord[] = []

  push(record: UndoRecord): void { this._records.push(record) }

  // The record to restore, and every record it also undoes, removed from the history.
  take(callId: string): UndoRecord | undefined {
    const at = this._records.findIndex((record) => record.callId === callId)
    if (at < 0) { return undefined }
    const [record] = this._records.splice(at)
    return record
  }

  list(): UndoRecord[] { return [...this._records] }

  clear(): void { this._records = [] }
}
