import React, { useEffect, useState } from 'react'
import { Box, Button, FormControl, IconButton, InputLabel, MenuItem, Select, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import { AddUrl, CompositionControls, OfferedContext } from '../../viewmodel/composition'
import { useStore } from '../hooks/useStore'
import { SectionTitle } from './parts'

type Format = 'graph' | 'translation'

type ContextOption = OfferedContext & { value: string }

const statusText = (status: string, entities?: number, error?: string): string =>
  error ? `failed: ${error}` : status === 'loading' ? 'loading' : entities === undefined ? 'live' : `${entities} entities`

/**
 * AddDataPanel
 *
 * @description Data this browser adds to the scene itself: a URL it fetches or listens to, a file, or another server
 *              context. What it adds is merged with the open context by type and key and is seen by this viewer only.
 *              A URL must allow cross-origin reads, and only the server's own entities can be asked of it.
 */

const AddDataPanel = ({ composition }: { composition: CompositionControls }) => {

  const { sources } = useStore(composition.store)
  const [url, setUrl] = useState('')
  const [transport, setTransport] = useState<AddUrl['transport']>('fetch')
  const [every, setEvery] = useState('60')
  const [format, setFormat] = useState<Format>('graph')
  const [translation, setTranslation] = useState('')
  const [problem, setProblem] = useState<string | undefined>()
  const [contexts, setContexts] = useState<ContextOption[]>([])
  const [context, setContext] = useState('')

  useEffect(() => {
    void composition.offered().then((offered) => setContexts(offered.map((c) => ({ ...c, value: `${c.request.oracle}:${c.request.context}` })))).catch(() => setContexts([]))
  }, [composition])

  const attempt = (add: () => void | Promise<void>): void => {
    setProblem(undefined)
    try {
      const done = add()
      if (done) { done.catch((err: Error) => setProblem(err.message)) }
    } catch (err) {
      setProblem((err as Error).message)
    }
  }

  const addUrl = (): void => attempt(() => {
    composition.addUrl({ url: url.trim(), transport, format, ...(transport === 'fetch' ? { intervalSec: Math.max(5, Number(every) || 60) } : {}), ...(format === 'translation' ? { translation } : {}) })
    setUrl('')
  })

  const addFile = (file: File): void => {
    void file.text().then((text) => attempt(() => composition.addFile({ name: file.name, text, format, ...(format === 'translation' ? { translation } : {}) })))
  }

  const addContext = (): void => {
    const option = contexts.find((c) => c.value === context)
    if (option) { attempt(() => composition.addContext(option.request, option.label)) }
  }

  return (
    <Box className="eg-add-data" sx={{ p: 1.5, bgcolor: 'background.paper', borderRight: 1, borderBottom: 1, borderColor: 'divider', overflowY: 'auto', maxHeight: '60vh' }}>
      <Typography variant="subtitle2">Add data to this view</Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>Merged with the open context by type and key, for you only.</Typography>

      <SectionTitle>Format</SectionTitle>
      <ToggleButtonGroup size="small" exclusive value={format} onChange={(_e, next: Format | null) => next && setFormat(next)} aria-label="Format">
        <ToggleButton value="graph">Graph</ToggleButton>
        <ToggleButton value="translation">Bindings</ToggleButton>
      </ToggleButtonGroup>
      {format === 'translation' && (
        <TextField label="Bindings (JSON)" value={translation} onChange={(e) => setTranslation(e.target.value)} multiline minRows={4} maxRows={12} fullWidth size="small" sx={{ mt: 1 }} slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: 'monospace', fontSize: 12 } } }} />
      )}

      <SectionTitle>From a URL</SectionTitle>
      <TextField label="URL" value={url} onChange={(e) => setUrl(e.target.value)} fullWidth size="small" placeholder="https://…" />
      <Box sx={{ display: 'grid', gridTemplateColumns: transport === 'fetch' ? 'minmax(0, 1fr) 90px' : 'minmax(0, 1fr)', gap: 1, mt: 1.5 }}>
        <FormControl size="small" fullWidth>
          <InputLabel id="eg-add-transport">Read by</InputLabel>
          <Select labelId="eg-add-transport" label="Read by" value={transport} onChange={(e) => setTransport(e.target.value as AddUrl['transport'])}>
            <MenuItem value="fetch">Fetching</MenuItem>
            <MenuItem value="events">Server-sent events</MenuItem>
            <MenuItem value="socket">WebSocket</MenuItem>
          </Select>
        </FormControl>
        {transport === 'fetch' && <TextField label="Every, s" value={every} onChange={(e) => setEvery(e.target.value)} size="small" slotProps={{ htmlInput: { inputMode: 'numeric' } }} />}
      </Box>
      <Button variant="outlined" size="small" sx={{ mt: 1 }} disabled={!url.trim()} onClick={addUrl}>Add URL</Button>

      <SectionTitle>From a file</SectionTitle>
      <Button variant="outlined" size="small" component="label">
        Choose file
        <input hidden type="file" accept=".json,.jsonl,.ndjson,application/json" onChange={(e) => { const file = e.target.files?.[0]; if (file) { addFile(file) } e.target.value = '' }} />
      </Button>

      <SectionTitle>Another context from the server</SectionTitle>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 1, mt: 1, alignItems: 'center' }}>
        <FormControl size="small" fullWidth>
          <InputLabel id="eg-add-context">Context</InputLabel>
          <Select labelId="eg-add-context" label="Context" value={context} onChange={(e) => setContext(e.target.value)}>
            {contexts.map((c) => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
          </Select>
        </FormControl>
        <Button variant="outlined" size="small" disabled={!context} onClick={addContext}>Add</Button>
      </Box>

      {problem && <Typography role="alert" variant="body2" sx={{ color: 'error.main', mt: 1 }}>{problem}</Typography>}

      <SectionTitle>Added</SectionTitle>
      {sources.length === 0 && <Typography variant="body2" sx={{ color: 'text.secondary' }}>Nothing yet.</Typography>}
      {sources.map((source) => (
        <Box key={source.id} className="eg-added-source" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, py: 0.5 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 500 }}>{source.label}</Typography>
            <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', wordBreak: 'break-all' }}>{source.detail}</Typography>
            <Typography variant="caption" sx={{ display: 'block', color: source.error ? 'error.main' : 'text.secondary' }}>{statusText(source.status, source.entities, source.error)}</Typography>
          </Box>
          <Tooltip title="Remove"><IconButton size="small" aria-label={`Remove ${source.label}`} onClick={() => composition.remove(source.id)}><CloseIcon fontSize="small" /></IconButton></Tooltip>
        </Box>
      ))}
    </Box>
  )
}

export default AddDataPanel
