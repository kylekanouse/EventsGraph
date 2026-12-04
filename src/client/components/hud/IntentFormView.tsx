import React, { useState } from 'react'
import { Box, Typography } from '@mui/material'
import { DetailsDocument } from '../../../contract'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { FormTarget } from '../../viewmodel/intentForm'
import { refKey } from '../../viewmodel/refs'
import ParamsForm from '../controls/ParamsForm'

const sameTarget = (a: FormTarget, b: FormTarget): boolean => a === 'scene' || b === 'scene' ? a === b : refKey(a) === refKey(b)

/**
 * IntentFormView
 *
 * @description The read being filled in, shown where its target is: under the scene's actions, or under an
 *              entity's.
 */

const IntentFormView = ({ viewer, target, onAnswer }: { viewer: Viewer, target: FormTarget, onAnswer?: (label: string, document: DetailsDocument | undefined) => void }) => {

  const state = useStore(viewer.actions.form.store)
  const [busy, setBusy] = useState(false)
  if (!state || !sameTarget(state.target, target)) { return null }

  const submit = async (): Promise<void> => {
    setBusy(true)
    try {
      const label = state.label, document = await viewer.actions.submitForm()
      if (!viewer.actions.form.state) { onAnswer?.(label, document) }
    } finally { setBusy(false) }
  }

  return (
    <Box className="eg-intent-form" role="group" aria-label={state.label} sx={{ mt: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Typography variant="subtitle2">{state.label}</Typography>
      {state.description && <Typography variant="body2" sx={{ color: 'text.secondary' }}>{state.description}</Typography>}
      <ParamsForm schema={state.schema} values={state.values} problem={state.problem} busy={busy} submitLabel="Ask"
        onChange={(name, value) => viewer.actions.form.set(name, value)} onSubmit={() => { void submit() }} onCancel={() => viewer.actions.form.close()} />
    </Box>
  )
}

export default IntentFormView
