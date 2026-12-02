import React from 'react'
import { Alert, Box, Button, Typography } from '@mui/material'
import LessonRunner from '../../viewmodel/Lesson'
import { useStore } from '../hooks/useStore'
import { formatValue } from '../../viewmodel/format'
import { predictionText } from '../../viewmodel/Prediction'

/**
 * LessonPanel
 *
 * @description The lessons on offer, and the one being followed: its step's title and text, what the step could not
 *              do, what its intents answered, and the way to the previous and next steps.
 */

const LessonPanel = ({ lessons }: { lessons: LessonRunner }) => {

  const state = useStore(lessons.store)
  const lesson = state.lesson

  if (!lesson) {
    return (
      <Box className="eg-lessons" sx={{ p: 2 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>Lessons</Typography>
        {!state.offered.length && <Typography variant="body2" sx={{ color: 'text.secondary' }}>This server offers no lessons.</Typography>}
        {state.offered.map((offered) => (
          <Box key={offered.id} sx={{ mb: 1.5 }}>
            <Typography variant="subtitle2">{offered.title}</Typography>
            {offered.summary && <Typography variant="body2" sx={{ color: 'text.secondary', mb: 0.5 }}>{offered.summary}</Typography>}
            <Button size="small" variant="outlined" onClick={() => { void lessons.start(offered) }}>Start</Button>
          </Box>
        ))}
      </Box>
    )
  }

  const step = lesson.steps[state.index]
  const problems = state.problems[state.index] ?? []
  const notes = state.notes[state.index] ?? []
  const details = state.details[state.index]
  const busy = state.phase === 'opening' || state.phase === 'entering' || state.phase === 'waiting' || state.phase === 'predicting'
  const prediction = state.predictions[state.index]

  return (
    <Box className="eg-lessons" role="region" aria-label="Lesson" sx={{ p: 2 }}>
      <Typography variant="overline" sx={{ color: 'text.secondary' }}>{lesson.title}</Typography>
      {state.phase === 'failed' && <Alert severity="error" sx={{ my: 1 }}>The lesson could not open its context: {state.reason}</Alert>}
      {state.phase === 'opening' && <Typography variant="body2" sx={{ color: 'text.secondary' }}>Opening…</Typography>}
      {state.phase !== 'opening' && state.phase !== 'failed' && (
        <>
          <Typography variant="caption" className="eg-lesson-step" sx={{ display: 'block', color: 'text.secondary' }}>Step {state.index + 1} of {lesson.steps.length}</Typography>
          <Typography variant="h6" component="h2" sx={{ lineHeight: 1.3, my: 0.5 }}>{step.title}</Typography>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>{step.text}</Typography>
          {state.phase === 'predicting' && state.predicting && (
            <Alert severity="info" className="eg-lesson-predict" sx={{ mt: 1 }}>{state.predicting.prompt} Click in the scene to place it; Next waits for it.</Alert>
          )}
          {prediction && <Alert severity={prediction.outcome === 'ok' ? 'success' : 'warning'} className="eg-lesson-prediction" sx={{ mt: 1 }}>{predictionText(prediction)}</Alert>}
          {state.phase === 'waiting' && state.waiting && <Typography variant="body2" className="eg-lesson-waiting" role="status" sx={{ mt: 1, color: 'text.secondary', fontStyle: 'italic' }}>{state.waiting}</Typography>}
          {problems.length > 0 && (
            <Alert severity="warning" className="eg-lesson-problems" sx={{ mt: 1 }}>
              {problems.map((problem) => <div key={problem}>{problem}</div>)}
            </Alert>
          )}
          {notes.map((note) => <Typography key={note} variant="caption" component="div" sx={{ color: 'text.secondary', mt: 0.5 }}>{note}</Typography>)}
          {details?.sections.map((section) => 'fields' in section && (
            <Box key={section.title} sx={{ mt: 1 }}>
              <Typography variant="subtitle2">{section.title}</Typography>
              {section.fields.map((field) => (
                <Typography key={field.label} variant="body2"><Box component="span" sx={{ color: 'text.secondary' }}>{field.label}: </Box>{formatValue(field.value)}</Typography>
              ))}
            </Box>
          ))}
        </>
      )}
      <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
        <Button size="small" variant="outlined" disabled={busy || state.index === 0 || state.phase === 'failed'} onClick={() => { void lessons.previous() }}>Previous</Button>
        <Button size="small" variant="contained" disabled={busy || state.index >= lesson.steps.length - 1 || state.phase === 'failed'} onClick={() => { void lessons.next() }}>Next</Button>
        <Button size="small" onClick={() => lessons.stop()}>Stop</Button>
      </Box>
    </Box>
  )
}

export default LessonPanel
