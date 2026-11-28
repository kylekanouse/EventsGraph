import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { buildImportGraph, crossings, isTestFile, packageOf, reachableFrom, specifiersOf } from './importGraph'

const root = path.resolve(__dirname, '../..')
const graph = buildImportGraph(root)

const ENTRIES = ['src/client/index.tsx', 'src/server/index.ts']

// Client files that still import server code. Each phase that removes one deletes its line here; the list only shrinks.
const CLIENT_TO_SERVER_BASELINE: string[] = [
  'src/client/components/controls/requests/GeneratedRequestControls.tsx -> src/server/constants.ts',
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
// Tests that check a retired field is refused may name it.
const REFUSAL_TESTS: string[] = ['src/contract/__tests__/requests.test.ts', 'src/server/session/__tests__/sessions.test.ts']

const RETIRED: Array<{ name: string, pattern: RegExp, reason: string, allowedIn?: string[] }> = [
  { name: '3d-force-graph-vr', pattern: /3d-force-graph-vr/, reason: 'the scene engine is the only renderer' },
  { name: 'LegacyForceGraphRenderer', pattern: /LegacyForceGraphRenderer/, reason: 'the scene engine is the only renderer' },
  { name: 'rendererFromQuery', pattern: /rendererFromQuery/, reason: 'the scene engine is the only renderer' },
  { name: 'mongoose', pattern: /mongoose/, reason: 'Events Graph has no database' },
  { name: 'twitter', pattern: /twitter/i, reason: 'the Twitter oracle is removed' },
  { name: 'tweet', pattern: /tweet/i, reason: 'the Twitter oracle is removed' },
  { name: '…V1 identifiers', pattern: /[A-Za-z]V1\b|\bv1(?!\/)\b/, reason: 'contract v1 is removed' },
  { name: 'v1ToV2', pattern: /v1ToV2/, reason: 'contract v1 is removed' },
  { name: 'getGraphData', pattern: /getGraphData/, reason: 'feeds are the only way to request a graph' },
  { name: 'getDataStream', pattern: /getDataStream/, reason: 'feeds are the only way to request a graph' },
  { name: 'graphStream', pattern: /graphStream/, reason: 'feeds are the only way to request a graph' },
  { name: 'buildResponse', pattern: /buildResponse/, reason: 'feeds are the only way to request a graph' },
  { name: 'LinearAssociation', pattern: /LinearAssociation/, reason: 'sources send their own links' },
  { name: 'basicnetwork-operations', pattern: /basicnetwork-operations|BASICNETWORK_OPERATIONS/, reason: 'BasicNetwork live replaces it' },
  { name: 'EventsGraphDataRepo', pattern: /EventsGraphDataRepo/, reason: 'OracleRegistry holds the oracles' },
  { name: 'IEventsGraphCollection', pattern: /IEventsGraphCollection/, reason: 'adapters implement OracleAdapter' },
  { name: 'FeedSources', pattern: /FeedSources|IFeedContext|isFeedContext/, reason: 'the session opens feeds through its FeedOpener port' },
  { name: 'collection', pattern: /\bcollection\b/, reason: 'requests name an oracle', allowedIn: REFUSAL_TESTS },
  { name: 'isStream', pattern: /isStream/, reason: 'the manifest says whether a context streams', allowedIn: REFUSAL_TESTS },
  { name: 'requestId', pattern: /requestId/, reason: 'the open is acknowledged with its feed id', allowedIn: REFUSAL_TESTS },
  { name: 'ContextRequest', pattern: /ContextRequest/, reason: 'requests are OpenFeedRequest' },
  { name: 'old viewer events', pattern: /getGraphFeed|graphMessage|closeStream|streamsClosed|'feedOpened'|feedClosed|feedFailed/, reason: 'the viewer protocol is openFeed, feedMessage, feedRejected and feedEnded' },
  { name: 'GraphDataService', pattern: /GraphDataService/, reason: 'FeedClient holds the viewer\'s feed' },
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

  it('adapters leave parameter checks and the field policy to the feed boundary', () => {
    const adapters = graph.files.filter((file) => /^src\/server\/sources\/(RemoteHttpSseOracle|McpOracle)\.ts$|^src\/server\/sources\/inprocess\//.test(file) && !isTestFile(file))
    expect(adapters.length).toBeGreaterThan(3)
    expect(adapters.filter((file) => /checkParams|applyFieldPolicy/.test(fs.readFileSync(path.join(root, file), 'utf8')))).toEqual([])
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

  const vendored = (file: string): boolean => file.startsWith('src/client/lib/tween/')
  const scanned = [...graph.files.filter((file) => file !== 'src/__tests__/architecture.test.ts' && !vendored(file)), 'package.json', 'vite.config.ts']
  const texts = scanned.map((file) => ({ file, text: fs.readFileSync(path.join(root, file), 'utf8') }))

  it.each(RETIRED)('$name ($reason)', ({ pattern, allowedIn = [] }) => {
    expect(texts.filter(({ file, text }) => !allowedIn.includes(file) && pattern.test(text)).map(({ file }) => file)).toEqual([])
  })
})
