import type { SceneRenderer } from '../engine/scene/SceneRenderer'

// What view models may read from the scene. Type-only, so view models never load the engine.
export type SceneReader = Pick<SceneRenderer, 'size' | 'record' | 'linkRecord' | 'links' | 'neighbours' | 'nodes' | 'on'>
