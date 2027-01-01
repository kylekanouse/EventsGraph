import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { buildImportGraph, crossings, isTestFile, packageOf, reachableFrom, specifiersOf } from './importGraph'
import { buildRegistry } from '../server/sources'
import { DEFAULT_THEME } from '../client/theme'

const root = path.resolve(__dirname, '../..')
const graph = buildImportGraph(root)

// The demo's build swaps its server and node files in by path, so no import names them.
const ENTRIES = ['src/client/index.tsx', 'src/server/index.ts', 'src/demo/server.ts', 'src/demo/worker.ts', 'src/demo/node/crypto.ts', 'src/demo/node/fs.ts', 'src/demo/node/pino.ts']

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
  // USGS's real-time feeds live under /feed/v1.0/, which is the agency's path, not this contract's version.
  { name: '…V1 identifiers', pattern: /[A-Za-z]V1\b|\bv1(?!\/)\b/, reason: 'contract v1 is removed', allowedIn: ['src/server/sources/builtin/quakes.json'] },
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
  { name: 'ActiveNodesDisplay', pattern: /ActiveNodesDisplay/, reason: 'the status bar shows what is loaded' },
  { name: 'Active Node count', pattern: /Active Node count/, reason: 'the HUD shows feed and selection, not open 3D panels' },
  { name: 'BottomDrawer', pattern: /BottomDrawer|bottomToggle/, reason: 'the legend in the context panel is the kind filter' },
  { name: 'NodeTypesSelectDisplay', pattern: /NodeTypesSelectDisplay/, reason: 'the legend in the context panel is the kind filter' },
  { name: 'ActiveType', pattern: /ActiveType/, reason: 'the kind filter is called a kind filter' },
  { name: '_applyKindFilter', pattern: /_applyKindFilter|_hiddenByFilter/, reason: 'Layers decide what is hidden' },
  { name: 'hiddenKinds', pattern: /hiddenKinds|initiallyHidden/, reason: 'Layers decide what is hidden; kinds a source hides start as hidden layers' },
  { name: 'NodeDisplay', pattern: /NodeDisplay/, reason: 'the HUD and the headset panel render one EntityDetails' },
  { name: 'VRPanel', pattern: /VRPanel/, reason: 'the headset panel is lib/headset/DetailsPanel' },
  { name: 'NodeUrl', pattern: /NodeUrl/, reason: 'links out are navigate actions' },
  { name: 'VRControlsUI', pattern: /VRControlsUI|activateControls/, reason: 'previous and next live in the panels' },
  { name: 'geoPins', pattern: /geoPins|geoPinning|declaresGeo|GLOBE_RADIUS/, reason: 'views place nodes through app/space' },
  { name: 'pinAt', pattern: /\bpinAt\b/, reason: 'constrain holds any set of axes' },
  { name: 'MAIN_PLANE_COLOR', pattern: /MAIN_PLANE_COLOR/, reason: 'the red ground plane is removed; foundations draw reference geometry' },
  { name: 'mergedFrom', pattern: /mergedFrom/, reason: 'merges reach viewers as identity events on the delta' },
  { name: 'built-in views', pattern: /BUILTIN_VIEWS|viewsFor|valueLabels|kindLayer|\bCATALOGUE\b/, reason: 'views come from manifests and overlays; assets from the served catalogue' },
  { name: 'in-code quakes', pattern: /QuakeHub|createQuakesOracle|httpQuakeApis|inprocess\/quakes/, reason: 'the earthquake world is configuration (src/server/sources/builtin/quakes.json)' },
  { name: 'ContractAdapter', pattern: /ContractAdapter|FromContract\b/, reason: 'the scene\'s types are the contract\'s' },
  { name: 'first-use palettes', pattern: /OrdinalPalette|HULL_COLOURS|schemePaired/, reason: 'identity comes from a declared slot or a hash of the name, never arrival order' },
  { name: 'domain activity colours', pattern: /activityColors/, reason: 'activities take their node\'s identity or their outcome\'s colour' },
  { name: 'actions as a declaration', pattern: /\bRunActionRequest\b|\bRunActionAnswer\b|\brunAction\b|\bActionDescriptor\b|\bintentAction\b|run_action/, reason: 'contract 8: a context declares intents, run through runIntent and run_intent; older actions are translated at the port', allowedIn: ['src/server/agent/__tests__/control.test.ts', 'src/server/agent/__tests__/fixtures/mcp-tools-contract4.json'] },
  { name: 'reserved provenance attrs', pattern: /PROVENANCE_ATTRS|provenanceAttrs|isReservedAttr|'_sources'/, reason: 'contract 8: provenance is a node field' },
  { name: 'the profile path', pattern: /createProfileEncoding|legendFromEncoding|encodingKeys|semanticEncoding|ACTIVITY_SOUND_URL|bee_buzz/, reason: 'contract 7: expression comes from meaning; older profiles are translated and dropped at the port' },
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

  it('only src/contract/zod.ts imports zod, so no schema is built before it configures zod', () => {
    const direct = graph.files.filter((file) => !isTestFile(file) && file !== 'src/contract/zod.ts' && graph.packages.get(file)?.has('zod'))
    expect(direct).toEqual([])
  })

  // JMESPath is the translators' expression language, shared by server and browser composition.
  const COMPOSE_PACKAGES = ['jmespath']

  it('the shared composition module imports only the contract and itself, and JMESPath', () => {
    const files = graph.files.filter((file) => file.startsWith('src/compose/') && !isTestFile(file))
    expect(files.length).toBeGreaterThan(0)
    const outside = files.flatMap((file) => [
      ...[...graph.imports.get(file) || []].filter((target) => !target.startsWith('src/contract/') && !target.startsWith('src/compose/')).map((target) => `${file} -> ${target}`),
      ...[...graph.packages.get(file) || []].filter((pkg) => !COMPOSE_PACKAGES.includes(pkg)).map((pkg) => `${file} -> ${pkg}`),
    ])
    expect(outside).toEqual([])
  })

  it('the server never imports client code', () => {
    expect(imported('src/server/', 'src/client/')).toEqual([])
  })

  it('the client never imports server code', () => {
    expect(imported('src/client/', 'src/server/')).toEqual([])
  })

  it('rooms and sessions never import each other', () => {
    expect([...imported('src/server/room/', 'src/server/session/'), ...imported('src/server/session/', 'src/server/room/')]).toEqual([])
  })

  it('the session core imports no adapter', () => {
    expect(['sources', 'transport', 'agent', 'room'].flatMap((dir) => imported('src/server/session/', `src/server/${dir}/`))).toEqual([])
  })

  it('adapters leave parameter checks, the field policy and action policy to the boundary and the broker', () => {
    const adapters = graph.files.filter((file) => /^src\/server\/sources\/(RemoteHttpSseOracle|McpOracle)\.ts$|^src\/server\/sources\/inprocess\//.test(file) && !isTestFile(file))
    expect(adapters.length).toBeGreaterThan(3)
    expect(adapters.filter((file) => /checkParams|applyFieldPolicy|checkAction|actionPolicy/.test(fs.readFileSync(path.join(root, file), 'utf8')))).toEqual([])
  })

  it('the world reaches sources only through its port: no adapter, session, transport, agent or room', () => {
    const adapters = ['src/server/sources/RemoteHttpSseOracle.ts', 'src/server/sources/McpOracle.ts', 'src/server/sources/inprocess/', 'src/server/sources/translated/', 'src/server/sources/OracleRegistry.ts', 'src/server/sources/index.ts']
    expect([...adapters, 'src/server/session/', 'src/server/transport/', 'src/server/agent/', 'src/server/room/'].flatMap((to) => imported('src/server/world/', to))).toEqual([])
  })

  it('the session core never imports the world', () => {
    expect(imported('src/server/session/', 'src/server/world/')).toEqual([])
  })

  it('the model proxy stays a leaf: session, sources and world never import it', () => {
    expect(['session', 'sources', 'world'].flatMap((dir) => imported(`src/server/${dir}/`, 'src/server/assistant/'))).toEqual([])
  })

  it('the model proxy imports only the contract, the platform and the shared model adapters', () => {
    const files = graph.files.filter((file) => file.startsWith('src/server/assistant/') && !isTestFile(file))
    expect(files.length).toBeGreaterThan(0)
    expect(files.flatMap((file) => [...graph.imports.get(file) || []].filter((target) => !['src/contract/', 'src/server/platform/', 'src/server/assistant/', 'src/models/'].some((dir) => target.startsWith(dir))).map((target) => `${file} -> ${target}`))).toEqual([])
  })

  it('the shared model adapters import only the contract and themselves, and no package', () => {
    const files = graph.files.filter((file) => file.startsWith('src/models/') && !isTestFile(file))
    expect(files.length).toBeGreaterThan(0)
    const outside = files.flatMap((file) => [
      ...[...graph.imports.get(file) || []].filter((target) => !target.startsWith('src/contract/') && !target.startsWith('src/models/')).map((target) => `${file} -> ${target}`),
      ...[...graph.packages.get(file) || []].map((pkg) => `${file} -> ${pkg}`),
    ])
    expect(outside).toEqual([])
  })

  it('only the session holds a waiting write, and only the viewer transport confirms one', () => {
    const server = graph.files.filter((file) => file.startsWith('src/server/') && !isTestFile(file))
    const naming = (pattern: RegExp): string[] => server.filter((file) => pattern.test(fs.readFileSync(path.join(root, file), 'utf8')))
    expect(naming(/\bPendingWrite\b/)).toEqual(['src/server/session/Session.ts'])
    expect(naming(/\bconfirmIntent\b|\bcancelIntent\b/).sort()).toEqual(['src/server/session/Session.ts', 'src/server/transport/viewer.ts'])
  })

  it('agent control has no path to confirming a write', () => {
    const agent = graph.files.filter((file) => file.startsWith('src/server/agent/') && !isTestFile(file))
    expect(agent.length).toBeGreaterThan(0)
    expect(agent.filter((file) => /confirmIntent|cancelIntent|ConfirmIntentRequest|'confirm'/.test(fs.readFileSync(path.join(root, file), 'utf8')))).toEqual([])
    expect(imported('src/server/agent/', 'src/server/transport/socket.ts')).toEqual([])
  })

  it('source integration does not know its consumers', () => {
    expect(['session', 'transport', 'agent'].flatMap((dir) => imported('src/server/sources/', `src/server/${dir}/`))).toEqual([])
  })
})

describe('architecture: client layers', () => {

  const SCENE_PORT = 'src/client/engine/scene/SceneRenderer.ts'

  it('view models import only the contract, themselves, and the scene port\'s types; no packages', () => {
    const files = graph.files.filter((file) => file.startsWith('src/client/viewmodel/') && !isTestFile(file))
    expect(files.length).toBeGreaterThan(0)
    const outside = files.flatMap((file) => {
      const text = fs.readFileSync(path.join(root, file), 'utf8')
      return [
        ...[...graph.imports.get(file) || []]
          .filter((target) => !target.startsWith('src/contract/') && !target.startsWith('src/client/viewmodel/'))
          .filter((target) => target !== SCENE_PORT || /^import (?!type )[^\n]*\/SceneRenderer'/m.test(text))
          .map((target) => `${file} -> ${target}`),
        ...[...graph.packages.get(file) || []].map((pkg) => `${file} -> ${pkg}`),
      ]
    })
    expect(outside).toEqual([])
  })

  it('the desktop HUD reads view models only, never the engine, the legacy layer, the feed or model providers', () => {
    expect(['engine', 'lib', 'feed', 'assistant'].flatMap((dir) => imported('src/client/components/hud/', `src/client/${dir}/`))).toEqual([])
  })

  it('model providers import only the contract, view models, the shared model adapters and themselves', () => {
    const files = graph.files.filter((file) => file.startsWith('src/client/assistant/') && !isTestFile(file))
    expect(files.length).toBeGreaterThan(0)
    const outside = files.flatMap((file) => [
      ...[...graph.imports.get(file) || []].filter((target) => !['src/contract/', 'src/client/viewmodel/', 'src/client/assistant/', 'src/models/'].some((dir) => target.startsWith(dir))).map((target) => `${file} -> ${target}`),
      ...[...graph.packages.get(file) || []].map((pkg) => `${file} -> ${pkg}`),
    ])
    expect(outside).toEqual([])
  })

  it('the headset renderer reaches the assistant through view models, never a model provider', () => {
    expect(imported('src/client/lib/headset/', 'src/client/assistant/')).toEqual([])
  })

  it('browser composition imports only the contract, the shared composition core, view models and itself', () => {
    const files = graph.files.filter((file) => file.startsWith('src/client/world/') && !isTestFile(file))
    expect(files.length).toBeGreaterThan(0)
    const outside = files.flatMap((file) => [...graph.imports.get(file) || []]
      .filter((target) => !['src/contract/', 'src/compose/', 'src/client/viewmodel/', 'src/client/world/'].some((dir) => target.startsWith(dir)))
      .map((target) => `${file} -> ${target}`))
    expect(outside).toEqual([])
  })

  it('renderers reach browser composition through the viewer, never directly', () => {
    expect([...imported('src/client/components/', 'src/client/world/'), ...imported('src/client/lib/headset/', 'src/client/world/')]).toEqual([])
  })

  it('the headset renderer and the desktop HUD never import each other', () => {
    expect([...imported('src/client/lib/headset/', 'src/client/components/'), ...imported('src/client/components/hud/', 'src/client/lib/headset/')]).toEqual([])
  })

  it('the engine draws channels and never learns what they mean', () => {
    expect(imported('src/client/engine/', 'src/client/viewmodel/')).toEqual([])
  })

  // Spaces, foundations, derived geometry, the engine and the view models must serve any domain; a domain's words
  // there mean a domain leaked in.
  it('generic client code names no data domain', () => {
    const DOMAIN = /\b(quakes?|earthquakes?|seism[a-z]*|usgs|emsc|tsunami|hypocent[a-z]*|bgp|ripe(stat)?|caida|autonomous systems?|routing|plate boundar[a-z]*|coastlines?|suppliers?|shipments?|replenish[a-z]*|stock-?outs?|supply network|warehouses?|primes?|divisors?|factoris[a-z]*|factorials?|residues?|times tables?|cardioid|ulam|sieve|collatz|galton|number cloud)\b/i
    const generic = (file: string): boolean => !isTestFile(file) && (['src/client/app/space/', 'src/client/app/foundation/', 'src/client/engine/', 'src/client/viewmodel/', 'src/client/theme/', 'src/client/encoding/'].some((dir) => file.startsWith(dir)) || file === 'src/client/app/derived.ts')
    const found = graph.files.filter(generic).flatMap((file) => {
      const match = fs.readFileSync(path.join(root, file), 'utf8').match(DOMAIN)
      return match ? [`${file}: ${match[0]}`] : []
    })
    expect(graph.files.filter(generic).length).toBeGreaterThan(20)
    expect(found).toEqual([])
  })
})

describe('architecture: one language', () => {

  const THEME = 'src/client/theme/'

  // Who realises roles: encoding for the scene, the HUD for the interface, and the composition root that wires them.
  const THEME_READERS = ['src/client/encoding/', 'src/client/components/hud/', 'src/client/app/']

  it('view models name roles and never read a theme, so a theme cannot change which meaning a role carries', () => {
    expect(imported('src/client/viewmodel/', THEME)).toEqual([])
  })

  it('the engine draws the values it is given and never reads a theme', () => {
    expect(imported('src/client/engine/', THEME)).toEqual([])
  })

  it('the theme imports nothing outside itself', () => {
    const files = graph.files.filter((file) => file.startsWith(THEME) && !isTestFile(file))
    expect(files.length).toBeGreaterThan(0)
    expect(files.flatMap((file) => [
      ...[...graph.imports.get(file) || []].filter((target) => !target.startsWith(THEME)).map((target) => `${file} -> ${target}`),
      ...[...graph.packages.get(file) || []].map((pkg) => `${file} -> ${pkg}`),
    ])).toEqual([])
  })

  it('only encoding, the HUD and the composition root read the theme', () => {
    const readers = graph.files.filter((file) => !isTestFile(file) && !file.startsWith(THEME) && [...graph.imports.get(file) || []].some((target) => target.startsWith(THEME)))
    expect(readers.filter((file) => !THEME_READERS.some((dir) => file.startsWith(dir)))).toEqual([])
  })

  const HEX = /#[0-9a-fA-F]{6}\b|0x[0-9a-fA-F]{6}\b/g

  const SOUND = /\bsound"?\s*:/g

  const count = (files: string[], pattern: RegExp): number =>
    files.reduce((sum, file) => sum + (fs.readFileSync(path.join(root, file), 'utf8').match(pattern)?.length ?? 0), 0)

  const walk = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) { return entry.name === '__tests__' ? [] : walk(rel) }
    return /\.(ts|json)$/.test(entry.name) ? [rel] : []
  })

  // Ratchet: this count may fall and never rise. Lower the limit when a change lowers the count.
  const CLIENT_COLOURS = 10

  it('built-in sources choose no colours or sounds: a view names ground roles', () => {
    const files = [...walk('src/server/sources/builtin'), ...walk('src/server/sources/inprocess')]
    expect(files.length).toBeGreaterThan(5)
    expect(count(files, HEX)).toBe(0)
    expect(count(files, SOUND)).toBe(0)
  })

  it('the theme has a value for every ground role a built-in view names', () => {
    const named = buildRegistry().listManifests().flatMap((manifest) => manifest.contexts.flatMap((context) => context.views ?? []))
      .flatMap((view) => [...(view.foundation ?? []), ...(view.layers ?? [])].map((entry) => entry.style?.color).filter((c): c is string => !!c))
    expect(named.length).toBeGreaterThan(5)
    expect(named.filter((role) => !DEFAULT_THEME.has(role))).toEqual([])
  })

  it(`generic client code writes no new colour values; the theme holds them (at most ${CLIENT_COLOURS})`, () => {
    const generic = graph.files.filter((file) => !isTestFile(file) && !file.startsWith(THEME)
      && (['src/client/app/space/', 'src/client/app/foundation/', 'src/client/engine/', 'src/client/viewmodel/', 'src/client/encoding/', 'src/client/components/hud/'].some((dir) => file.startsWith(dir)) || file === 'src/client/app/derived.ts'))
    expect(count(generic, HEX)).toBeLessThanOrEqual(CLIENT_COLOURS)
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
    ;['vite.config.mts', 'vitest.config.mts', 'eslint.config.mjs'].forEach((config) => {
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
  const scanned = [...graph.files.filter((file) => file !== 'src/__tests__/architecture.test.ts' && !vendored(file)), 'package.json', 'vite.config.mts']
  const texts = scanned.map((file) => ({ file, text: fs.readFileSync(path.join(root, file), 'utf8') }))

  it.each(RETIRED)('$name ($reason)', ({ pattern, allowedIn = [] }) => {
    expect(texts.filter(({ file, text }) => !allowedIn.includes(file) && pattern.test(text)).map(({ file }) => file)).toEqual([])
  })
})
