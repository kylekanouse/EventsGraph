import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { buildImportGraph, crossings, isTestFile, packageOf, reachableFrom, specifiersOf } from './importGraph'

const root = path.resolve(__dirname, '../..')
const graph = buildImportGraph(root)

const ENTRIES = ['src/client/index.tsx', 'src/server/index.ts']

// Client files that still import server code. Each phase that removes one deletes its line here; the list only shrinks.
const CLIENT_TO_SERVER_BASELINE: string[] = [
  'src/client/components/app.tsx -> src/server/domain/IApp.ts',
  'src/client/components/controls/requests/GeneratedRequestControls.tsx -> src/server/constants.ts',
  'src/client/components/controls/requests/RequestControls.tsx -> src/server/constants.ts',
  'src/client/components/controls/requests/basicnetwork/RequestBasicNetworkOperations.tsx -> src/server/constants.ts',
  'src/client/components/controls/requests/dummydata/RequestDummyData.tsx -> src/server/constants.ts',
  'src/client/components/controls/requests/dummydata/RequestDummyData.tsx -> src/server/lib/repos/oracles/dummydata/data/DummyDataType.d.ts',
  'src/client/components/controls/requests/twitter/RequestTweetFilterStreamControls.tsx -> src/server/constants.ts',
  'src/client/components/controls/requests/twitter/RequestTweetSearchControls.tsx -> src/server/constants.ts',
  'src/client/components/controls/requests/twitter/RequestTweetsLookupControls.tsx -> src/server/constants.ts',
  'src/client/components/controls/requests/twitter/RequestTwitterUserControls.tsx -> src/server/constants.ts',
  'src/client/data/mock.twitter.tweet-looup.request.ts -> src/server/constants.ts',
  'src/client/engine/render/defaultEncoding.ts -> src/server/lib/Utils.ts',
  'src/client/lib/Loader.ts -> src/server/lib/Utils.ts',
  'src/client/lib/SceneManager.ts -> src/server/constants.ts',
  'src/client/lib/Utils.ts -> src/server/constants.ts',
  'src/client/lib/Utils.ts -> src/server/lib/Utils.ts',
  'src/client/lib/observers/CommandsObserved.ts -> src/server/constants.ts',
  'src/client/lib/observers/KeysControllerOberved.ts -> src/server/constants.ts',
  'src/client/lib/observers/NodeFocusedObserved.ts -> src/server/constants.ts',
  'src/client/lib/observers/VRControlsClickedObserved.ts -> src/server/constants.ts',
]

// Packages no source file imports but the app still needs.
const IMPLICIT_DEPENDENCIES: Record<string, string> = {
  '@emotion/react': 'styling engine required by @mui/material',
  '@emotion/styled': 'styling engine required by @mui/material',
}

// Identifiers and package names of removed concepts. A phase that retires a concept adds its names.
const RETIRED: Array<{ token: string, reason: string }> = [
  { token: '3d-force-graph-vr', reason: 'the scene engine is the only renderer' },
  { token: 'LegacyForceGraphRenderer', reason: 'the scene engine is the only renderer' },
  { token: 'rendererFromQuery', reason: 'the scene engine is the only renderer' },
  { token: 'mongoose', reason: 'Events Graph has no database' },
]

const imported = (from: string, to: string): string[] => crossings(graph, from, to)

describe('architecture: dependency rules', () => {

  it('the contract imports only zod and itself', () => {
    const outside = graph.files.filter((file) => file.startsWith('src/contract/') && !isTestFile(file)).flatMap((file) => [
      ...[...graph.imports.get(file) || []].filter((target) => !target.startsWith('src/contract/')).map((target) => `${file} -> ${target}`),
      ...[...graph.packages.get(file) || []].filter((pkg) => pkg !== 'zod').map((pkg) => `${file} -> ${pkg}`),
    ])
    expect(outside).toEqual([])
  })

  it('the server never imports client code', () => {
    expect(imported('src/server/', 'src/client/')).toEqual([])
  })

  it('client imports of server code only shrink', () => {
    expect(imported('src/client/', 'src/server/')).toEqual(CLIENT_TO_SERVER_BASELINE)
  })

  it('rooms and sessions never import each other', () => {
    expect([...imported('src/server/room/', 'src/server/session/'), ...imported('src/server/session/', 'src/server/room/')]).toEqual([])
  })

  it('the session core imports no adapter', () => {
    expect(['sources', 'transport', 'agent', 'room'].flatMap((dir) => imported('src/server/session/', `src/server/${dir}/`))).toEqual([])
  })

  it('source integration does not know its consumers', () => {
    expect(['session', 'transport', 'agent'].flatMap((dir) => imported('src/server/sources/', `src/server/${dir}/`))).toEqual([])
  })
})

describe('architecture: no dead code', () => {

  it('every source file is reachable from an entry point or a test', () => {
    const reachable = reachableFrom(graph, [...ENTRIES, ...graph.files.filter(isTestFile)])
    const dead = graph.files.filter((file) => !reachable.has(file) && !file.endsWith('.d.ts'))
    expect(dead).toEqual([])
  })

  it('every runtime dependency is imported or listed as implicit', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }
    const used = new Set<string>()
    graph.packages.forEach((pkgs) => pkgs.forEach((pkg) => used.add(pkg)))
    ;['vite.config.ts', 'vitest.config.ts', 'eslint.config.mjs'].forEach((config) => {
      specifiersOf(fs.readFileSync(path.join(root, config), 'utf8')).forEach((specifier) => {
        const pkg = packageOf(specifier)
        if (pkg) { used.add(pkg) }
      })
    })
    const unused = Object.keys(manifest.dependencies).filter((pkg) => !used.has(pkg) && !(pkg in IMPLICIT_DEPENDENCIES))
    expect(unused).toEqual([])
  })

  it('relative imports match the case of the files they name', () => {
    expect(graph.caseMismatches).toEqual([])
  })
})

describe('architecture: retired concepts stay retired', () => {

  const scanned = [...graph.files.filter((file) => file !== 'src/__tests__/architecture.test.ts'), 'package.json', 'vite.config.ts']
  const texts = scanned.map((file) => ({ file, text: fs.readFileSync(path.join(root, file), 'utf8') }))

  it.each(RETIRED)('$token ($reason)', ({ token }) => {
    expect(texts.filter(({ text }) => text.includes(token)).map(({ file }) => file)).toEqual([])
  })
})
