import React, { useEffect, useState } from 'react'
import { Alert, Autocomplete, Box, Button, Checkbox, CircularProgress, Divider, FormControlLabel, Radio, RadioGroup, TextField, Typography } from '@mui/material'
import { AssistantControls } from '../../viewmodel/assistant/controls'
import { ProviderOption } from '../../viewmodel/assistant/ports'
import { useStore } from '../hooks/useStore'

const optionLabel = (option: ProviderOption): string => option.connection.model ? `${option.connection.providerLabel}: ${option.connection.model}` : option.connection.providerLabel

// OpenRouter with the viewer's own key: sign in (OpenRouter mints a key with the limit they set) or paste one, then
// choose a model that takes tools.
const OpenRouterSetup = ({ assistant, onConnected }: { assistant: AssistantControls, onConnected?: () => void }) => {

  const openRouter = assistant.openRouter
  const [hasKey, setHasKey] = useState(openRouter.hasKey())
  const [remember, setRemember] = useState(false)
  const [limit, setLimit] = useState('5')
  const [pasting, setPasting] = useState(false)
  const [key, setKey] = useState('')
  const [models, setModels] = useState<Array<{ id: string, name: string }> | undefined>()
  const [model, setModel] = useState<{ id: string, name: string } | null>(null)
  const [problem, setProblem] = useState<string | undefined>()

  useEffect(() => {
    if (!hasKey || models) { return }
    openRouter.models().then(setModels).catch((err: Error) => setProblem(err.message))
  }, [hasKey, models, openRouter])

  if (!hasKey) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Typography variant="body2">Use your own OpenRouter account. Signing in leaves this page and comes back to it; OpenRouter makes a key with the spending limit you set.</Typography>
        <TextField size="small" label="Spending limit, US dollars" value={limit} onChange={(event) => setLimit(event.target.value)} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
        <FormControlLabel control={<Checkbox size="small" checked={remember} onChange={(event) => setRemember(event.target.checked)} />} label={<Typography variant="caption">Keep the key until this tab closes (otherwise until the page reloads)</Typography>} />
        <Button size="small" variant="outlined" onClick={() => { const value = Number(limit); void openRouter.signIn({ limit: Number.isFinite(value) && value > 0 ? value : undefined, remember }) }}>Sign in with OpenRouter</Button>
        {!pasting && <Button size="small" onClick={() => setPasting(true)}>Paste a key instead</Button>}
        {pasting && (
          <Box sx={{ display: 'flex', gap: 0.5 }}>
            <TextField size="small" type="password" label="OpenRouter key" value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off" sx={{ flex: 1 }} />
            <Button size="small" disabled={!key.trim()} onClick={() => { openRouter.setKey(key, remember); setKey(''); setHasKey(true) }}>Save</Button>
          </Box>
        )}
      </Box>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {!models && !problem && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><CircularProgress size={16} /><Typography variant="body2">Reading OpenRouter's models…</Typography></Box>}
      {models && (
        <Autocomplete size="small" options={models} value={model} onChange={(_event, value) => setModel(value)} getOptionLabel={(option) => option.name} isOptionEqualToValue={(a, b) => a.id === b.id}
          renderInput={(params) => <TextField {...params} label="Model (takes tools)" />} />
      )}
      {model && <Alert severity="warning" sx={{ py: 0 }}>Your questions and the scene, including data you added yourself, go to OpenRouter and on to the company that serves {model.id}. You pay OpenRouter for what it uses; the panel counts tokens.</Alert>}
      {model && <Button size="small" variant="contained" onClick={() => { if (assistant.openRouter.connect(model.id)) { onConnected?.() } }}>Use {model.name}</Button>}
      {problem && <Typography variant="caption" sx={{ color: 'error.main' }}>{problem}</Typography>}
      <Button size="small" color="inherit" onClick={() => { openRouter.forget(); setHasKey(false); setModels(undefined); setModel(null) }}>Forget the OpenRouter key</Button>
    </Box>
  )
}

/**
 * AssistantConnect
 *
 * @description Choosing the model the assistant uses: one on this computer or the server's, or a cloud model with the
 *              viewer's own account. Each choice says what leaves the device before the first question; ones that cannot
 *              be used say why.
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
      <Divider sx={{ my: 0.5 }} />
      <Typography variant="overline" sx={{ color: 'text.secondary', lineHeight: 1.5 }}>Cloud, with your own account</Typography>
      <OpenRouterSetup assistant={assistant} onConnected={onConnected} />
    </Box>
  )
}

export default AssistantConnect
