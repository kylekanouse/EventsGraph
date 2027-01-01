import React from 'react'
import { Box, Chip, Link, Tooltip, Typography } from '@mui/material'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import SmartToyIcon from '@mui/icons-material/SmartToy'
import GroupsIcon from '@mui/icons-material/Groups'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { FeedStatusState } from '../../viewmodel/FeedStatus'
import FindBox from './FindBox'
import OperatorMenu from './OperatorMenu'
import AudioMenu from './AudioMenu'
import { HEALTH_LOOK } from '../../viewmodel/Semantics'
import { healthSwatch } from '../../viewmodel/legend'
import type { ColourRole } from '../../viewmodel/expression/roles'
import { DEFAULT_THEME } from '../../theme'
import { SwatchDot } from './parts'
import { AssistantControls } from '../../viewmodel/assistant/controls'

const PHASES: Record<FeedStatusState['phase'], { text: string, role: ColourRole }> = {
  idle: { text: 'No feed', role: 'semantic.unknown' },
  opening: { text: 'Opening', role: 'interface.accent' },
  loading: { text: 'Loading', role: 'interface.accent' },
  live: { text: 'Live', role: 'semantic.recovery' },
  loaded: { text: 'Loaded', role: 'interface.accent' },
  failed: { text: 'Failed', role: 'semantic.error' },
  closed: { text: 'Closed', role: 'semantic.unknown' },
}

const plural = (n: number, one: string, many: string = one + 's'): string => `${n.toLocaleString()} ${n === 1 ? one : many}`

const Sep = () => <Box component="span" sx={{ color: 'divider', mx: 0.5 }}>|</Box>

const AssistantStatus = ({ assistant }: { assistant: AssistantControls }) => {
  const { connection } = useStore(assistant.store)
  if (!connection) { return null }
  return (
    <Tooltip title={connection.disclosure}>
      <Chip size="small" variant="outlined" color={connection.reach === 'device' ? 'default' : 'warning'} label={`Assistant: ${connection.reach === 'device' ? 'local' : connection.providerLabel}`} onClick={() => assistant.open()} sx={{ height: 22 }} />
    </Tooltip>
  )
}

/**
 * StatusBar
 *
 * @description What is loaded and whether it is healthy, in one line: feed state, source and context, counts, event
 *              rate, warnings, isolation and layer changes, sound and what waits to be acknowledged, the operator's
 *              controls, Find, room, the assistant and agent control.
 */

const StatusBar = ({ viewer, onShowErrors }: { viewer: Viewer, onShowErrors?: () => void }) => {

  const status = useStore(viewer.status.store)
  const filter = useStore(viewer.filter.store)
  const layers = useStore(viewer.layers.store)
  useStore(viewer.semantics)
  const health = status.phase === 'idle' ? {} : viewer.inspector.overview().health
  const log = useStore(viewer.log.store)
  const counts = useStore(viewer.counts)
  const presence = useStore(viewer.presence)
  const phase = PHASES[status.phase]
  const feedHealth = status.health

  const phaseText = status.phase === 'loading' && status.progress !== undefined ? `${phase.text} ${Math.round(status.progress * 100)}%` : phase.text

  return (
    <Box className="eg-status-bar" role="status" aria-live="polite" sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, height: 40, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider', color: 'text.primary', fontSize: 13, whiteSpace: 'nowrap' }}>
      <Tooltip title={status.reason ?? ''} disableHoverListener={!status.reason}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box component="span" sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: DEFAULT_THEME.hex(phase.role), flex: 'none' }} />
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{phaseText}</Typography>
        </Box>
      </Tooltip>
      {status.title && (
        <Typography variant="body2" sx={{ color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
          {status.title.oracle} › <Box component="span" sx={{ color: 'text.primary' }}>{status.title.context}</Box>
        </Typography>
      )}
      {status.phase !== 'idle' && (
        <>
          <Sep />
          <Typography variant="body2">{plural(counts.nodes, 'node')} · {plural(counts.links, 'link')}</Typography>
          <Sep />
          <Typography variant="body2" title="Activities per second over the last 5 seconds">{log.rate < 10 ? log.rate.toFixed(1) : Math.round(log.rate)} ev/s</Typography>
        </>
      )}
      {(['critical', 'warning', 'unknown'] as const).filter((state) => health[state]).map((state) => (
        <Tooltip key={state} title={`${health[state]} ${HEALTH_LOOK[state].label.toLowerCase()} ${health[state] === 1 ? 'node' : 'nodes'}`}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }} aria-label={`${health[state]} ${state}`}>
            <SwatchDot swatch={healthSwatch(state)} shape="ring" ring={HEALTH_LOOK[state].ring} size={10} />
            <Typography variant="body2">{health[state]}</Typography>
          </Box>
        </Tooltip>
      ))}
      {status.warnings > 0 && (
        <Tooltip title={feedHealth
          ? `${feedHealth.invalid} invalid, ${feedHealth.rateLimited} over the rate limit, ${feedHealth.rejected} refused by the server; ${status.local} refused here`
          : `${status.local} refused here`}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, color: 'warning.main' }} aria-label={`${status.warnings} warnings`}>
            <WarningAmberIcon sx={{ fontSize: 16 }} />
            <Typography variant="body2">{status.warnings}</Typography>
          </Box>
        </Tooltip>
      )}
      {log.errors60s > 0 && (
        <Chip size="small" color="error" variant="outlined" label={`${log.errors60s} errors/min`} onClick={onShowErrors} sx={{ height: 22 }} />
      )}
      {filter.isolate && (
        <Chip size="small" color="primary" label={`Isolated: ${viewer.inspector.title(filter.isolate)}`} onDelete={() => viewer.filter.isolate(undefined)} sx={{ height: 22 }} />
      )}
      {layers.state.solo !== undefined && (
        <Chip size="small" color="primary" label={`Solo: ${layers.specs.find((spec) => spec.id === layers.state.solo)?.label ?? layers.state.solo}`} onDelete={() => viewer.layers.solo(undefined)} sx={{ height: 22 }} />
      )}
      {viewer.layers.changed() > (layers.state.solo !== undefined ? 1 : 0) && (
        <Chip size="small" variant="outlined" label={`Layers changed: ${viewer.layers.changed()}`} onDelete={() => viewer.layers.reset()} sx={{ height: 22 }} />
      )}
      <Box sx={{ flex: 1 }} />
      <AudioMenu viewer={viewer} />
      <OperatorMenu operator={viewer.operator} />
      {viewer.about && <Link href={viewer.about.source} target="_blank" rel="noreferrer" variant="body2">View the code on GitHub</Link>}
      <FindBox viewer={viewer} />
      {presence.room && (
        <Tooltip title={`Room ${presence.room}: ${plural(presence.people, 'person', 'people')}`}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <GroupsIcon sx={{ fontSize: 18 }} />
            <Typography variant="body2">{presence.room} · {presence.people}</Typography>
          </Box>
        </Tooltip>
      )}
      {__ENABLE_ASSISTANT__ && viewer.assistant && <AssistantStatus assistant={viewer.assistant} />}
      {viewer.agentAllowed && (
        <Tooltip title="An agent may act on this scene">
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'warning.main' }}>
            <SmartToyIcon sx={{ fontSize: 18 }} />
            <Typography variant="body2">Agent control on</Typography>
          </Box>
        </Tooltip>
      )}
    </Box>
  )
}

export default StatusBar
