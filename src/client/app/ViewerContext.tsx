import React, { createContext, useContext } from 'react'
import { Viewer } from './compose'

const ViewerContext = createContext<Viewer | null>(null)

export const ViewerProvider = ({ viewer, children }: { viewer: Viewer | null, children: React.ReactNode }) => (
  <ViewerContext.Provider value={viewer}>{children}</ViewerContext.Provider>
)

// Null until the scene exists.
export const useViewer = (): Viewer | null => useContext(ViewerContext)
