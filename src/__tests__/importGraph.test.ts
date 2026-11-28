import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { buildImportGraph, crossings, packageOf, reachableFrom } from './importGraph'

let root: string

const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  fs.writeFileSync(path.join(root, file), text)
}

beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'import-graph-')))
  write('src/a/entry.ts', [
    "import Thing from './Thing'",
    "import Worker from './job.worker?worker'",
    "import tween from './vendor/tween'",
    "import { z } from 'zod'",
    "import { Client } from '@scope/pkg/client/index.js'",
    "import fs from 'fs'",
    "const legacy = require('./old')",
    "import '../b/side'",
  ].join('\n'))
  write('src/a/Thing.ts', 'export default 1')
  write('src/a/job.worker.ts', '')
  write('src/a/vendor/tween.d.ts', '')
  write('src/a/vendor/tween.js', '')
  write('src/a/old.ts', '')
  write('src/b/side.ts', "import x from '../a/Thing'")
  write('src/c/wrongCase.ts', "import x from '../a/thing'")
  write('src/b/__tests__/side.test.ts', "import y from '../../a/Thing'")
  write('src/b/orphan.ts', '')
})

afterAll(() => { fs.rmSync(root, { recursive: true, force: true }) })

describe('importGraph', () => {

  it('resolves workers, type shims, requires and side-effect imports', () => {
    const graph = buildImportGraph(root)
    expect([...graph.imports.get('src/a/entry.ts') || []].sort()).toEqual([
      'src/a/Thing.ts', 'src/a/job.worker.ts', 'src/a/old.ts', 'src/a/vendor/tween.d.ts', 'src/a/vendor/tween.js', 'src/b/side.ts',
    ])
    expect(reachableFrom(graph, ['src/a/entry.ts']).has('src/b/orphan.ts')).toBe(false)
  })

  it('names packages without subpaths or builtins', () => {
    const graph = buildImportGraph(root)
    expect([...graph.packages.get('src/a/entry.ts') || []].sort()).toEqual(['@scope/pkg', 'zod'])
    expect(packageOf('node:fs')).toBeUndefined()
    expect(packageOf('three/addons/x.js')).toBe('three')
  })

  it('reports an import whose case differs from the file on disk', () => {
    const caseInsensitive = fs.existsSync(path.join(root, 'src/a/THING.ts'))
    const graph = buildImportGraph(root)
    expect(graph.caseMismatches).toEqual(caseInsensitive ? [{ from: 'src/c/wrongCase.ts', specifier: '../a/thing', actual: 'src/a/Thing.ts' }] : [])
  })

  it('leaves test files out of crossings', () => {
    expect(crossings(buildImportGraph(root), 'src/b/', 'src/a/')).toEqual(['src/b/side.ts -> src/a/Thing.ts'])
  })
})
