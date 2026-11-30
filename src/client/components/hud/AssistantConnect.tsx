import React, { useEffect, useState } from 'react'
import { Alert, Box, Button, CircularProgress, FormControlLabel, Radio, RadioGroup, Typography } from '@mui/material'
import { AssistantControls } from '../../viewmodel/assistant/controls'
import { ProviderOption } from '../../viewmodel/assistant/ports'
import { useStore } from '../hooks/useStore'

const optionLabel = (option: ProviderOption): string => option.connection.model ? `${option.connection.providerLabel}: ${option.connection.model}` : option.connection.providerLabel

/**
 * AssistantConnect
 *
 * @description Choosing the model the assistant uses. Each choice says what leaves the device before the first
 *              question; ones that cannot be used say why.
 */

const AssistantConnect = ({ assistant, onConnected }: { assistant: AssistantControls, onConnected?: () => void }) => {

  const providers = useStore(assistant.providers)
  const available = providers.options.filter((option) => option.available)
  const [chosen, setChosen] = useState<string | undefined>()

  useEffect(() => { void assistant.refreshProviders() }, [assistant])

  const selected = available.find((option) => option.id === chosen) ?? available.find((option) => option.id === providers.preferred) ?? available[0]

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Typography variant="body2">Choose a model. The assistant runs on a model you bring; Events Graph pays for none.</Typography>
      {providers.loading && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><CircularProgress size={16} /><Typography variant="body2">Looking for models on this computer…</Typography></Box>}
      {!providers.loading && available.length > 0 && (
        <RadioGroup value={selected?.id ?? ''} onChange={(event) => setChosen(event.target.value)}>
          {available.map((option) => <FormControlLabel key={option.id} value={option.id} control={<Radio size="small" />} label={<Typography variant="body2">{optionLabel(option)}</Typography>} />)}
        </RadioGroup>
      )}
      {selected && <Alert severity={selected.connection.reach === 'device' ? 'info' : 'warning'} sx={{ py: 0 }}>{selected.connection.disclosure}</Alert>}
      {selected && <Button variant="contained" size="small" onClick={() => { if (assistant.connect(selected.id)) { onConnected?.() } }}>Use this model</Button>}
      {!providers.loading && providers.options.filter((option) => !option.available).map((option) => (
        <Typography key={option.id} variant="caption" sx={{ color: 'text.secondary' }}>{optionLabel(option)}: {option.reason}</Typography>
      ))}
      {!providers.loading && !available.length && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          No model found. Install Ollama, run <code>ollama pull gemma4:26b</code>, and look again.
        </Typography>
      )}
      <Button size="small" onClick={() => void assistant.refreshProviders()} disabled={providers.loading}>Look again</Button>
    </Box>
  )
}

export default AssistantConnect
