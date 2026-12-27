import React, { useEffect, useRef, useState } from 'react'
import { Box, InputBase, List, ListItemButton, ListItemText, Paper } from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'
import { Viewer } from '../../app/Viewer'
import { FindResult } from '../../viewmodel/find'
import { typing } from './hudKeys'

/**
 * FindBox
 *
 * @description Finds a node by label or id. "/" opens it from anywhere; Enter selects the highlighted result, which
 *              also moves the camera to it and leaves the mouse on the panels, where its details are. Leaving without
 *              a choice gives the mouse back to whatever had it.
 */

const FindBox = ({ viewer }: { viewer: Viewer }) => {

  const input = useRef<HTMLInputElement | null>(null)
  const fromScene = useRef(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FindResult[]>([])
  const [highlight, setHighlight] = useState(0)

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== '/' || typing()) { return }
      event.preventDefault()
      fromScene.current = !viewer.hudActive()
      viewer.useHud()
      input.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [viewer])

  const search = (text: string): void => {
    setQuery(text)
    setResults(viewer.find(text))
    setHighlight(0)
  }

  const close = (): void => {
    setQuery('')
    setResults([])
    input.current?.blur()
  }

  const leave = (): void => {
    const back = fromScene.current
    close()
    if (back) { viewer.useScene() }
  }

  const choose = (result: FindResult | undefined): void => {
    if (!result) { return }
    viewer.selection.select({ node: result.id })
    close()
  }

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setHighlight((h) => Math.min(results.length - 1, h + 1)) }
    if (event.key === 'ArrowUp') { event.preventDefault(); setHighlight((h) => Math.max(0, h - 1)) }
    if (event.key === 'Enter') { choose(results[highlight]) }
    if (event.key === 'Escape') { event.stopPropagation(); leave() }
  }

  return (
    <Box className="eg-find" sx={{ position: 'relative' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, border: 1, borderColor: 'divider', borderRadius: 1, height: 28 }}>
        <SearchIcon fontSize="small" sx={{ color: 'text.secondary' }} />
        <InputBase
          inputRef={input}
          value={query}
          placeholder="Find  /"
          onChange={(e) => search(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => { fromScene.current = false }}
          inputProps={{ 'aria-label': 'Find a node by label or id' }}
          sx={{ fontSize: 13, width: 160 }}
        />
      </Box>
      {query && (
        <Paper elevation={8} sx={{ position: 'absolute', top: 32, left: 0, width: 280, zIndex: 2 }}>
          {results.length === 0
            ? <Box sx={{ p: 1.5, color: 'text.secondary', fontSize: 13 }}>No node matches “{query}”</Box>
            : (
              <List dense disablePadding role="listbox">
                {results.map((result, i) => (
                  <ListItemButton key={result.id} selected={i === highlight} onMouseDown={(e) => { e.preventDefault(); choose(result) }} role="option">
                    <ListItemText primary={result.label ?? result.id} secondary={[result.kind, result.label ? result.id : undefined].filter(Boolean).join(' · ')} />
                  </ListItemButton>
                ))}
              </List>
            )}
        </Paper>
      )}
    </Box>
  )
}

export default FindBox
