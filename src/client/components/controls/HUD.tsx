import React, { useEffect, useRef, useState } from 'react'
import { Box } from '@mui/material'
import IHUDProps from '../../domain/IHUDProps'
import StatusBar from '../hud/StatusBar'
import Toasts from '../hud/Toasts'
import ConfirmCard from '../hud/ConfirmCard'
import ContextPanel from '../hud/ContextPanel'
import HoverCard from '../hud/HoverCard'
import EventDock from '../hud/EventDock'
import LeftRail, { RailPanel } from '../hud/LeftRail'
import SceneKeys from '../hud/SceneKeys'
import ModeHint from '../hud/ModeHint'
import { typing } from '../hud/hudKeys'
import { useStore } from '../hooks/useStore'
import { createStore } from '../../viewmodel/store'
import { offers } from '../../lib/server'

const NO_ASSISTANT = createStore({ openRequests: 0 })

/**
 * HUD
 *
 * @description The desktop renderer: status bar, sources, added data, room and assistant on the left, the context panel on the right,
 *              keys to the view over the scene, a line saying what the mouse acts on, the event dock along the bottom, the hover card and failure toasts.
 *              <kbd>`</kbd> hides and shows the panels, Enter opens details for the selection, and Esc in the HUD
 *              closes details, then the selection.
 */

const HUD = ({ onRequestControlsUpdate, room, selectedRequest, viewer }: IHUDProps) => {

  const [panels, setPanels] = useState(true)
  const [rail, setRail] = useState<RailPanel>('sources')
  const [dock, setDock] = useState(false)
  const [errorsOnly, setErrorsOnly] = useState(false)
  const [uncovered, setUncovered] = useState({ left: 0, right: 0 })
  const leftRef = useRef<HTMLDivElement>(null)
  const rightRef = useRef<HTMLDivElement>(null)

  // The panels cover the scene's sides, so the camera centres on what is left between them.
  useEffect(() => {
    if (!viewer) { return }
    const measure = (): void => {
      const from = leftRef.current?.getBoundingClientRect().right, to = rightRef.current?.getBoundingClientRect().left
      viewer.setUncovered(from ?? -Infinity, to ?? Infinity)
      setUncovered({ left: from ?? 0, right: to === undefined ? 0 : window.innerWidth - to })
    }
    const observer = new ResizeObserver(measure)
    ;[leftRef.current, rightRef.current].forEach((element) => { if (element) { observer.observe(element) } })
    window.addEventListener('resize', measure)
    measure()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [viewer, panels])

  useEffect(() => {
    if (!viewer) { return }
    const onKey = (event: KeyboardEvent): void => {
      if (typing() || document.querySelector('.MuiModal-root')) { return }
      if (event.code === 'Backquote') {
        setPanels((visible) => {
          if (visible) { viewer.useScene() } else { viewer.useHud() }
          return !visible
        })
      }
      if (event.key === 'Enter' && viewer.selection.state.selected) { viewer.selection.openDetails() }
      if (event.key === 'Escape' && viewer.hudActive()) {
        if (viewer.selection.state.details) { viewer.selection.closeDetails(); event.stopPropagation() } else if (viewer.selection.state.selected) { viewer.selection.clear(); event.stopPropagation() }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [viewer])

  const assistantState = useStore(viewer?.assistant?.store ?? NO_ASSISTANT)
  useEffect(() => {
    if (!assistantState.openRequests) { return }
    setPanels(true)
    setRail('assistant')
  }, [assistantState.openRequests])

  const showErrors = (): void => { setDock(true); setErrorsOnly(true) }

  return (
    <div id='hud'>
      {viewer && <div className='hud-status'><StatusBar viewer={viewer} onShowErrors={showErrors} /></div>}
      {panels && (
        <div className='hud-left' ref={leftRef}>
          <LeftRail panel={rail} onPanel={setRail} onOpen={onRequestControlsUpdate} selectedRequest={selectedRequest} room={offers.rooms ? room : undefined} composition={offers.addData ? viewer?.composition : undefined} assistant={viewer?.assistant} lessons={viewer?.lessons} />
        </div>
      )}
      {viewer && panels && <div className='hud-right' ref={rightRef}><ContextPanel viewer={viewer} /></div>}
      {viewer && <div className='hud-keys'><SceneKeys viewer={viewer} /></div>}
      {viewer && (
        <Box className='hud-bottom'>
          <Box className='hud-hint' style={uncovered}><ModeHint viewer={viewer} /></Box>
          <EventDock viewer={viewer} open={dock} onOpen={setDock} errorsOnly={errorsOnly} onErrorsOnly={setErrorsOnly} />
        </Box>
      )}
      {viewer && <HoverCard viewer={viewer} />}
      {viewer && <Toasts viewer={viewer} />}
      {viewer && <ConfirmCard viewer={viewer} />}
    </div>
  )
}

export default HUD
