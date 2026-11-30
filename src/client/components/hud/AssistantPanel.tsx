import React, { useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, Checkbox, Chip, Collapse, FormControlLabel, IconButton, Paper, TextField, Tooltip, Typography } from '@mui/material'
import RestartAltIcon from '@mui/icons-material/RestartAlt'
import SwapHorizIcon from '@mui/icons-material/SwapHoriz'
import UndoIcon from '@mui/icons-material/Undo'
import { AssistantControls } from '../../viewmodel/assistant/controls'
import { Turn } from '../../viewmodel/assistant/Conversation'
import { AnswerPart } from '../../viewmodel/assistant/citations'
import { useStore } from '../hooks/useStore'
import AssistantConnect from './AssistantConnect'

const STATUS: Record<Turn['status'], string> = {
  'thinking': 'Thinking…',
  'awaiting approval': 'Waiting for your answer…',
  'running tool': 'Working…',
  'answered': '',
  'failed': 'Failed',
  'cancelled': 'Cancelled',
}

// Plain text and citation buttons only: no markdown, images or HTML, so an answer cannot load anything.
const Answer = ({ parts, assistant }: { parts: AnswerPart[], assistant: AssistantControls }) => (
  <Typography variant="body2" component="div" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
    {parts.map((part, i) => part.type === 'text'
      ? <React.Fragment key={i}>{part.text}</React.Fragment>
      : <Chip key={i} size="small" label={part.title} disabled={part.gone || !part.ref} onClick={() => part.ref && assistant.show(part.ref)} sx={{ height: 20, mx: 0.25, maxWidth: 200 }} title={part.gone ? `${part.handle}: no longer in the scene` : part.handle} />)}
  </Typography>
)

const Trace = ({ turn }: { turn: Turn }) => (
  <Box sx={{ mt: 0.5, p: 1, bgcolor: 'action.hover', borderRadius: 1, fontSize: 12 }}>
    <Typography variant="caption" component="div">Scene brief: about {turn.briefTokens} tokens{turn.thinking ? '; thinking on' : ''}</Typography>
    {turn.modelCalls.map((call, i) => (
      <Typography key={i} variant="caption" component="div">
        Model call {i + 1}: {call.model}, {(call.ms / 1000).toFixed(1)} s{call.inputTokens !== undefined ? `, ${call.inputTokens} in` : ''}{call.outputTokens !== undefined ? `, ${call.outputTokens} out` : ''}{call.cachedTokens ? `, ${call.cachedTokens} cached` : ''}
      </Typography>
    ))}
    {turn.toolCalls.map((call) => (
      <Typography key={call.callId} variant="caption" component="div" sx={{ wordBreak: 'break-word' }}>
        {call.tool} ({call.risk}) {JSON.stringify(call.args)}: {call.status}{call.outcome ? `, ${call.outcome}` : ''}{call.ms !== undefined ? `, ${call.ms} ms` : ''}
      </Typography>
    ))}
  </Box>
)

const TurnView = ({ turn, assistant, undoable }: { turn: Turn, assistant: AssistantControls, undoable: Set<string> }) => {
  const [trace, setTrace] = useState(false)
  return (
    <Box sx={{ mb: 1.5 }}>
      <Paper variant="outlined" sx={{ p: 0.75, mb: 0.5, bgcolor: 'action.selected' }}>
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{turn.question}</Typography>
      </Paper>
      {turn.toolCalls.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 0.5 }}>
          {turn.toolCalls.map((call) => (
            <Chip key={call.callId} size="small" variant="outlined" label={call.title}
              color={call.status === 'done' ? 'default' : call.status === 'refused' || call.status === 'failed' ? 'warning' : call.status === 'declined' ? 'default' : 'primary'}
              onDelete={undoable.has(call.callId) ? () => assistant.undo(call.callId) : undefined}
              deleteIcon={undoable.has(call.callId) ? <Tooltip title="Undo this and later view changes"><UndoIcon /></Tooltip> : undefined}
              title={call.outcome} sx={{ height: 22 }} />
          ))}
        </Box>
      )}
      {turn.parts.length ? <Answer parts={turn.parts} assistant={assistant} /> : turn.text && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: 'text.secondary' }}>{turn.text}</Typography>}
      {STATUS[turn.status] && <Typography variant="caption" sx={{ color: turn.status === 'failed' ? 'error.main' : 'text.secondary' }}>{turn.reason && turn.status !== 'cancelled' ? turn.reason : STATUS[turn.status]}</Typography>}
      <Box>
        <Button size="small" sx={{ p: 0, minWidth: 0, fontSize: 11, color: 'text.secondary' }} onClick={() => setTrace(!trace)}>{trace ? 'Hide trace' : 'Trace'}</Button>
        <Collapse in={trace} unmountOnExit><Trace turn={turn} /></Collapse>
      </Box>
    </Box>
  )
}

/**
 * AssistantPanel
 *
 * @description The assistant in the desktop HUD: the conversation with citations, view changes that can be undone,
 *              approval cards, preset questions, cancel, and the model in use. Typing here triggers no HUD or scene
 *              shortcut.
 */

const AssistantPanel = ({ assistant }: { assistant: AssistantControls }) => {

  const state = useStore(assistant.store)
  const [question, setQuestion] = useState('')
  const [choosing, setChoosing] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const undoable = new Set(state.undoable.map((entry) => entry.callId))
  const presets = state.connection && !state.busy ? assistant.presets() : []

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [state.turns, state.approval])

  if (!state.connection || choosing) {
    return (
      <Box sx={{ p: 1.5 }}>
        <AssistantConnect assistant={assistant} onConnected={() => setChoosing(false)} />
        {state.connection && <Button size="small" onClick={() => setChoosing(false)}>Keep {state.connection.model}</Button>}
      </Box>
    )
  }

  const send = (): void => {
    if (!question.trim() || state.busy) { return }
    assistant.ask(question)
    setQuestion('')
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', maxHeight: 'calc(100vh - 120px)', p: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1 }}>
        <Chip size="small" label={`${state.connection.providerLabel}: ${state.connection.model}`} color={state.connection.reach === 'device' ? 'default' : 'warning'} sx={{ maxWidth: 240 }} />
        <Box sx={{ flex: 1 }} />
        <Tooltip title="Choose another model"><IconButton size="small" aria-label="Choose another model" onClick={() => setChoosing(true)}><SwapHorizIcon fontSize="small" /></IconButton></Tooltip>
        <Tooltip title="Start again"><IconButton size="small" aria-label="Start again" onClick={() => assistant.reset()}><RestartAltIcon fontSize="small" /></IconButton></Tooltip>
      </Box>

      <Box sx={{ overflowY: 'auto', flex: 1, minHeight: 80 }}>
        {state.notice && <Alert severity="info" sx={{ mb: 1, py: 0 }}>{state.notice}</Alert>}
        {!state.turns.length && <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1 }}>Ask about what the scene shows, or ask to focus, filter or switch views. Changes to your view can be undone.</Typography>}
        {state.turns.map((turn) => <TurnView key={turn.id} turn={turn} assistant={assistant} undoable={undoable} />)}
        {state.approval && (
          <Paper variant="outlined" sx={{ p: 1, mb: 1, borderColor: 'warning.main' }}>
            <Typography variant="subtitle2">{state.approval.title}?</Typography>
            <Typography variant="body2" sx={{ mb: 0.5 }}>{state.approval.summary}</Typography>
            {state.approval.details.map((detail) => <Typography key={detail.label} variant="caption" component="div" sx={{ wordBreak: 'break-word' }}><b>{detail.label}:</b> {detail.value}</Typography>)}
            <Box sx={{ display: 'flex', gap: 0.5, mt: 1, flexWrap: 'wrap' }}>
              <Button size="small" variant="contained" onClick={() => assistant.approve(state.approval?.callId as string)}>Allow once</Button>
              <Button size="small" onClick={() => assistant.approve(state.approval?.callId as string, true)}>Always allow in this conversation</Button>
              <Button size="small" color="inherit" onClick={() => assistant.decline(state.approval?.callId as string)}>Skip</Button>
            </Box>
          </Paper>
        )}
        <div ref={end} />
      </Box>

      {presets.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, my: 0.5 }}>
          {presets.map((preset) => <Chip key={preset.id} size="small" label={preset.label} onClick={() => assistant.ask(preset.question)} sx={{ height: 22 }} />)}
        </Box>
      )}

      <TextField
        multiline maxRows={4} size="small" placeholder="Ask about the scene" value={question}
        onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send() }
        }}
        slotProps={{ htmlInput: { 'aria-label': 'Ask the assistant', maxLength: 2000 } }}
      />
      <Box sx={{ display: 'flex', alignItems: 'center', mt: 0.5 }}>
        <Tooltip title="Slower, for questions that need analysis; this question only">
          <FormControlLabel control={<Checkbox size="small" checked={state.thinking} onChange={(event) => assistant.setThinking(event.target.checked)} />} label={<Typography variant="caption">Think it through</Typography>} />
        </Tooltip>
        <Box sx={{ flex: 1 }} />
        {state.busy
          ? <Button size="small" color="inherit" onClick={() => assistant.cancel()}>Cancel</Button>
          : <Button size="small" variant="contained" onClick={send} disabled={!question.trim()}>Ask</Button>}
      </Box>
      {(state.usage.inputTokens > 0 || state.usage.outputTokens > 0) && (
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>This conversation: {state.usage.inputTokens} tokens in, {state.usage.outputTokens} out</Typography>
      )}
    </Box>
  )
}

export default AssistantPanel
