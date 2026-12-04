import React from 'react'
import { Box, Button, FormControl, InputLabel, MenuItem, Select, Tooltip, Typography } from '@mui/material'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { SectionTitle } from './parts'
import IntentFormView from './IntentFormView'

/**
 * SceneActions
 *
 * @description The open context's actions on the whole scene, in the order it declares them: a button for each one
 *              with no parameters, a menu for each one whose only parameter is an enumeration, and a button that opens
 *              a form for each one with other parameters. Then the viewer's own graph algorithms, which work on
 *              whatever graph is shown, with what the last one marked and a way to clear it.
 */

const SceneActions = ({ viewer }: { viewer: Viewer }) => {

  useStore(viewer.semantics)
  const running = useStore(viewer.actions.store).running.scene
  const status = useStore(viewer.status.store)
  const marked = useStore(viewer.actions.algorithm).marked
  const actions = viewer.actions.scene()
  if (status.phase === 'idle') { return null }

  return (
    <>
    {actions.length > 0 && <Box className="eg-scene-actions" role="group" aria-label="Scene">
      <SectionTitle>Scene</SectionTitle>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        {actions.map((action) => action.param ? (
          <FormControl key={action.id} size="small" sx={{ minWidth: 120 }}>
            <InputLabel id={`scene-${action.id}`}>{action.label}</InputLabel>
            <Select labelId={`scene-${action.id}`} label={action.label} value="" disabled={running !== undefined}
              onChange={(e) => { void viewer.actions.runScene(action.id, { [action.param?.name as string]: e.target.value }) }}
              MenuProps={{ disableRestoreFocus: true }}>
              {action.param.options.map((option) => <MenuItem key={String(option)} value={option}>{`${action.param?.title}: ${option}`}</MenuItem>)}
            </Select>
          </FormControl>
        ) : (
          <Tooltip key={action.id} title={action.description ?? ''}>
            <span><Button size="small" variant="outlined" color={action.effect === 'write' ? 'warning' : 'primary'} disabled={running !== undefined}
              onClick={() => { if (action.params) { viewer.actions.form.open({ intent: action.id, label: action.label, description: action.description, params: action.params }, 'scene') } else { void viewer.actions.runScene(action.id, {}) } }}>
              {action.params || action.effect === 'write' ? `${action.label}...` : action.label}
            </Button></span>
          </Tooltip>
        ))}
      </Box>
      <IntentFormView viewer={viewer} target="scene" />
    </Box>}
    <Box className="eg-graph-algorithms" role="group" aria-label="Graph">
      <SectionTitle>Graph</SectionTitle>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Tooltip describeChild title="Every node reachable from the selected one, wave by wave"><Button size="small" variant="outlined" onClick={() => viewer.actions.runAlgorithm('breadthFirst')}>Search from selection</Button></Tooltip>
        <Tooltip describeChild title="The shortest path from the selected node to the node farthest from it"><Button size="small" variant="outlined" onClick={() => viewer.actions.runAlgorithm('shortestPath')}>Shortest path</Button></Tooltip>
        <Tooltip describeChild title="Edges that join every node shown with no cycle"><Button size="small" variant="outlined" onClick={() => viewer.actions.runAlgorithm('spanningTree')}>Spanning tree</Button></Tooltip>
        {marked && <Button size="small" onClick={() => viewer.actions.clearAlgorithm()}>Clear marks</Button>}
      </Box>
      {marked && <Typography variant="body2" className="eg-graph-marked" role="status" sx={{ mt: 1, color: 'text.secondary' }}>Marked: {marked}</Typography>}
    </Box>
    </>
  )
}

export default SceneActions
