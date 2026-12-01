# Changelog

All notable changes to this project are documented here. This
project adheres to [Keep a Changelog](https://keepachangelog.com/)
conventions.

## [Unreleased]

### Added

- **Number cloud demo** (`numbercloud`, *Demo: Number cloud*). The integers 2..N linked by division by a prime, at
  four sizes up to 20,000 (19,999 nodes, 47,864 links); colour by smallest prime factor, size and label priority by
  divisor count. Stories *walks* (division chains down to a prime) and *sieve* (Eratosthenes), shared per size and
  story within 40 to 100 payloads a second; *Cloud*, *Levels* and *Spiral* views; a *Factor* action.
- **Fully pinned layout.** When every node is pinned on all three axes, the layout stops after one tick instead of
  running until it cools, and resumes where it was once a node is freed. A burst of constraints, as a view change
  sends, posts one position frame instead of one per node.
- **Supply network demo** (`supplynetwork`, *Demo: Global supply network*). A synthetic, seeded supply network on
  Natural Earth geography at four sizes (about 1,850 to 18,000 sites), shared by every viewer of the same size,
  story and seed. Goods flow as activities within 60 to 150 payloads a second; storylines close a port, fail a
  sole-source supplier or spike demand, with reroutes and recovery; *Impact* and *Details* actions; operator
  controls for hubs, suppliers, demand and recovery; map, globe, tiers and network views. `npm run
  build:demo-places` rebuilds its places file.
- **Retention on activity kinds.** A manifest's activity kind may declare `retain` (`count`, `ageSec`), as an
  ontology occurrence type can; it becomes the implicit occurrence type's retention. An optional key, so contract
  version 5 is unchanged.
- **Camera lock.** A lock beside *Home* switches the current view between orbiting and flying, keeping the camera
  where it is. The supply network and quakes map views now fly; their globes still orbit.

- **Feed-open budget.** A session may open at most 10 feeds at once and then 1 a second; closing is never limited.
- **Feed audit lines.** Every feed opened, refused or ended writes an `audit: 'feed'` line with parameter keys, never
  their values. Tests check that a labelled session leaves no graph text or parameter value in the server log, and
  that browser storage keeps only the view id and layer state.
- **Session sample.** `?perf=<seconds>` records frame times, draw calls, heap and layout tick time while a real
  context runs, from the feed's first snapshot, in the benchmark's result format with a *Download JSON* link. The
  benchmark README gains a *Results* table for recorded figures.

- **In-app assistant** (behind `ENABLE_ASSISTANT`). A rail panel in the desktop HUD answers questions about the scene
  with citations that select the entity, and focuses, filters, switches views and goes home, each view change
  undoable; reads and opening a context wait for the viewer's approval. Models are the viewer's own: Ollama or LM
  Studio found on their computer, or the server's model proxy. Models see short handles, never raw ids, and every
  tool call is checked against the tool contract and the current scene before it runs; budgets per answer and per
  conversation, cancel, and a per-answer trace. A selection's *Explain* button and preset questions start one.
  `npm run eval:assistant` runs a live evaluation against a local Ollama.
- **Tool contract** (`src/contract/tools.ts`): every agent and assistant tool described once, with a risk level
  (`read`, `view`, `consequential`). The MCP control server registers its tools from it and gains `describe_entity`,
  `find`, `choose_view` and `home`; existing tool names and inputs are unchanged. The page answers agents and the
  assistant through one scene command seam.
- **The assistant and agents read the event stream's history.** A `recent_events` tool, for the assistant and over
  MCP, answers from the viewer's event log (its last 500 entries): events with their kind, entities, magnitude and
  error flag, and nodes added, removed or changed, newest first with counts by kind; filtered by node or link, kind of
  event, kind of entry, errors or age. The context's kinds of event join the assistant's vocabulary.
- **OpenRouter for the assistant.** Viewers sign in with OpenRouter (PKCE; the key it mints carries the spending
  limit they set) or paste a key, and choose any model OpenRouter lists as taking tools. The key stays in the
  browser, in memory unless they keep it for the tab.
- **Content Security Policy.** The page runs only its own scripts: no inline scripts and no eval, so A-Frame's
  bundled text layout is rewritten at build time without `new Function`, and zod parses without generated code.
  Fetches stay open for viewers' own sources; `EVENTSGRAPH_CSP_CONNECT_SRC` narrows them and `EVENTSGRAPH_CSP=off`
  turns the policy off.
- **Model proxy** (`EVENTSGRAPH_ASSISTANT_*`): the server can carry viewers' model calls to one model its operator
  configures, over the viewer's socket, one call at a time per session, rate-, time- and output-limited, with no
  message text logged.

- **Earthquakes from two agencies, one world (spike).** A built-in `quakes` oracle polls the USGS and the EMSC while a
  viewer watches and matches their reports into one quake per event: by EMSC's EventID service from magnitude 4.5,
  and by the same published rule run in Events Graph below that. Each value says which agency reported it, and
  disagreements show. Actions: *Quakes nearby* asks both agencies the same radius query and merges the answers into
  the asking viewer's scene only; links out to both agencies' event pages.
- **Shared composition module** (`src/compose/`): a world that merges entities from several sources by identity,
  with per-source values, conflicts, stubs and retraction. Entities keep a stable id through matches, splits and
  retractions (`IdentityTable`), and the world reports merges and splits.
- **Operator controls.** In-process contexts can declare controls over their shared state, run only by the operator
  through `/api/operator/controls` with `EVENTSGRAPH_OPERATOR_TOKEN`, one at a time, each attempt audited. The quakes
  oracle's *Disconnect* and *Reconnect* are controls, no longer viewer actions.
- **Readable earthquake world.** A geographic context opens with the whole globe in view. Regions sit at the centroid
  of their quakes; locating centres and agency feeds start hidden, so no spokes; EMSC's own locations are labelled
  "EMSC (own solution)". Encoding profiles take an `emphasis` channel for label priority, and quakes are labelled by
  magnitude; node kinds can be declared `hidden` to start hidden. Labels grow with distance from the camera. The red ground plane is gone.
- **Per-viewer subscriber.** Adapters' `open` and `run` receive the viewer (`{ session, feed }`) they serve.
- **Views and spaces** (`src/client/app/space/`). A view places nodes by their fields: cartesian axes pinned or
  pulled, or spherical (globe or map table, by latitude, longitude and depth), with a rule for nodes it cannot place,
  a home pose and a headset scale. The quakes context opens on a map table; `?view=globe` shows the globe.
- **Foundations.** Views draw reference geometry that is not data: surfaces, graticules, depth shells and bands, axes,
  and catalogue lines and labels. The map table and globe show Natural Earth coastlines and PB2002 plate boundaries,
  with depth bands at 70 and 300 km; on the globe, lines on the far side fade out. The scene port gains
  `setReference`; `npm run build:foundation` rebuilds the assets.
- **Layers and views.** A Layers tab in the context panel lists the data, derived and foundation layers: one per
  kind and relation, the viewer's own overlay, and those a view declares. Quakes have sub-layers by agency (both,
  EMSC only, USGS only), a magnitude minimum and drop lines from the surface to each hypocentre. Layers can be shown,
  hidden, soloed (alt-click or *Solo*) and faded; the view and layer state are remembered per context. The panel's
  footer credits every source and asset on show. A view switch and Home sit in the panel and over the scene, with a
  compass and a depth key; the legend names mapped values (*EMSC only*). In a headset, a controller's menu button
  opens a Layers page in the tabbed panel. `ViewFilter` keeps only isolation; `Layers` decides what is hidden, and
  the scene port gains `setLinkHidden` and named reference groups.
- **Operator menu.** With `?operator`, the status bar offers sign-in with the operator token, kept for the tab's
  session, and then the operator's controls, such as disconnecting and reconnecting an agency.
- **Navigation.** Views can orbit (drag), pan (right-drag) and zoom (wheel) on a desktop; contexts without a view fly
  as before. In a headset a view is a tabletop 1.5 m across: the grips move, turn and scale it, and the thumbstick
  teleports.
- **Scene engine.** The scene port gains `constrain` (hold any set of axes), `pull` (positioning forces towards an
  axis value or a radius), `setForces` (centring on or off) and a world transform that picking and node positions
  follow.
- **Internet routing, a second domain.** A built-in `routing` source shows the networks around one focus network
  (`EVENTSGRAPH_ROUTING_FOCUS`, GÉANT by default): relationships and customer cones from CAIDA AS Rank, neighbours
  from RIPEstat, and live route announcements from RIS Live, drawn as trails along the links on their path. A *Tiers*
  view puts networks on floors by customer-cone size; a *Rings* view puts them on rings by hops from the focus. Both
  have country hulls. Each source has a health node.
- **Polar spaces, hulls and images.** Views gain a `polar` space (radius, angle and height on a horizontal disc), shells
  drawn as rings in it, `hull` derived layers that outline each group of nodes by a property and follow the layout,
  and an `image` foundation primitive and catalogue asset that lies flat across the space. A sample floor plan with
  equipment pinned in metres shows it (*Dummy data: Equipment on a floor*). A flat cartesian space opens seen from
  above. An architecture test fails if the spaces, foundations, derived geometry, engine or view models name a data
  domain.
- **Browser composition.** An *Add data* panel on the left rail lets a viewer add a URL their browser polls or
  listens to (JSON, server-sent events, websocket), a JSON or JSON-lines file, or another server context, read as a
  graph or through bindings. The browser merges them with the open context by the same World the server uses, in a
  web worker: the server's entities keep their ids and fields, browser-only ones are `browser:<type>:<key>`, every
  node says where it came from (`via`), and only the server's entities can be asked of it. Local graphs pass the
  feed boundary's payload checks, which move with the field and URL policies to `src/compose/policy/`. The viewer can
  hold extra feeds beside the current one (`FeedClient.openExtra`).
- **Read intents, and the earthquake world as configuration.** Translated sources and composites declare read
  intents; the World routes each to every source that binds it (`all`) or to the one holding the entity (`owner`), in
  parallel within a time limit, and adds what they find to the asking viewer's overlay or, when shared, to everyone's.
  `<Intent>Requested` and `Completed`, `Partial` or `Failed` mark the entity, the answer names any source that failed,
  and every step is audited. Inputs perform intents with `operations` whose URLs read the target and params
  (`{=…}`); composites bind them to member actions, and their Details fan out to members. The in-code quakes oracle is
  retired: `quakes` is now `src/server/sources/builtin/quakes.json`, with Nearby as an intent, health nodes, regions
  at the centroid of their quakes, per-agency links and announcements of new, matched and revised quakes, and it
  builds the same world from the same answers. Agents gain `query_world` and `run_intent`; the hover card and the
  headset tag say what can be asked.
- **Composite contexts and the server World.** `composites` in `sources.json` merge member contexts of any sources
  into one World per context, shared by every viewer and opened with the first. Members' nodes and links become facts,
  resolvers apply across members, and each member's health is a `Source` node. Details are attributed to members; a
  member's read actions run on the member that holds the entity, and what they find goes to the asking viewer's
  overlay only. The operator can disconnect and reconnect a member, retracting exactly its facts. An entity cap shows
  the longest known entities and reports what each member lost. `WorldHub` in `src/server/world/` is the shared core,
  and translated sources run on it.
- **Translated sources.** A `translated` source in `sources.json` is configuration only: inputs over `http-json`
  polling, `ws-json` (snapshot plus push) or a `json-lines` file; bindings that translate each answer into entities,
  relations and occurrences with JMESPath and a fixed set of registered helpers; `mapping`, `service` and `association`
  resolvers; windowing of fast streams into counts and samples; and one World merging the inputs into a shared context.
  The earthquake world from USGS and EMSC is in `examples/translated/quakes.sources.json` and matches the built-in
  oracle's on the same answers; a felt-reports log attaches occurrences to the quakes the agencies define. The
  translator core (with the graph mapping and diff MCP sources use) lives in `src/compose/translate/`.
- **The full ontology.** Types gain layer defaults and a look (an encoding rule without a match), relations a
  display and a look, occurrences retention, and properties merge rules, tolerances and value labels; roles add
  `group` and `position`; intents are declared. The server serves each context with its types applied, so a type has
  one label, layer and look across contexts and the operator's ontology outranks the source. Retention cuts a
  snapshot's backlog and bounds the viewer's event log. The World merges properties by precedence, latest report,
  maximum or minimum, and the quakes oracle takes its merge rules from a declared type.
- **Views from configuration.** Contexts declare `views` in their manifests (spaces, foundations, layers, scale,
  poses, navigation), keyed on types and properties; colour maps take `labels` for the legend. `sources.json` gains an
  asset catalogue (`assets`) and view overlays (`views`, for `*` or `<oracle>/<context>`), merged by id over the
  source's views with `remove` and `default`; views that name undeclared or withheld properties, unknown types or
  assets outside the catalogue are left out and logged. The quakes oracle declares its map table and globe, and the
  catalogue is served with the manifests; the viewer holds no views or assets of its own. Automatic layers are
  `type:<type>`, `relation:<type>` and `overlay`.
- **Contract version 4: identity events and an ontology.** A delta can say which nodes merged into which, or split
  from which; the session checks they fit the delta, and the viewer's selection and isolation follow a merge. The
  quakes oracle sends them in place of a hidden attr. Each context's kinds and fields are its implicit ontology; an
  optional operator ontology (`EVENTSGRAPH_ONTOLOGY_FILE`) names and describes types for every source, and the
  effective ontology is served with the manifests, so a type has one label and legend row across contexts. Messages
  to viewers say `contractVersion: '4'`; sources may declare `'2'`, `'3'` or `'4'`; the viewer refuses a server on
  another version with a message saying so. Compatibility fixtures live in `src/contract/__tests__/fixtures/`.
- **Contract version 3: what data means.** All of it optional, so version 2 sources keep working and a manifest may
  say `'2'` or `'3'`. Manifests can describe fields (label, type, unit, format, role, and a health field with a value
  map) and kinds (labels, plurals, link phrases both ways, an activity kind's outcome). Activities take an `outcome`;
  snapshots and deltas take a source time `at`; a snapshot may carry up to 500 recent `activities` for the event log.
  Remote paths stay `/eventsgraph/v2/`.
- **Health and errors in the scene.** With a declared health field, nodes get a health ring (amber single, red double,
  grey dashed) and unhealthy nodes keep their labels at a distance; errors are drawn as diamonds. The status bar,
  Overview and legend count and explain health, and the Overview lists unhealthy nodes first.
- **Declared meaning in the panels**: labels with units ("Latency, ms"), relation phrases ("called by Gateway"),
  means of numeric activity fields, "updated at the source" times, and how many declared fields the server withholds
  (`withheld` in `GET /api/oracles`).
- **MCP contexts can declare `fields` and `kinds`** in `sources.json`.
- **Actions.** Contexts can declare actions: `navigate` (a link template opened in the browser, its origin fixed),
  `read` (answered by the source with details, a delta or a message) and `write` (declared, not run yet). The
  inspector shows the source's `describe` answer as *More from the source*, and its action buttons run reads; a delta
  answer arrives through the feed like any other. Viewers send `runAction`; remote sources answer
  `POST /eventsgraph/v2/contexts/{context}/actions/{action}`; MCP contexts map actions to tools; built-in oracles
  answer in code; agents get a `run_action` tool for reads.
- **Action policy and audit.** A configured source's reads run only if listed in `actions.allow`; `actions.write`
  reclassifies an action as a write. Every attempt leaves an audit line in the server log, with parameter keys and
  never their values. Sessions may run at most 4 actions at once and start 5 a second.

- **A status bar** across the top of the HUD: feed state (opening, loading with progress, live, loaded, failed,
  closed), source and context, node and link counts, activities per second, a warning count, Find, room and agent
  control. It replaces the "Active Node count" display and the agent badge.
- **Failure toasts** with *Retry* when a feed cannot be opened or fails.
- **Find** (<kbd>/</kbd>): search nodes by label or id; Enter selects the node and moves the camera to it.
- **Feed health.** The server counts each feed's payloads (received, applied, invalid, over the rate limit,
  refused) and sends `feedHealth` to the viewer at most once a second.
- **URL policy.** A node `url` that is not http(s) is removed at the feed boundary; the node and the feed carry on.
- **A context panel** on the right: an Overview (counts, errors, the worst nodes, and a legend generated from the
  encoding whose kind rows are the kind filter) and the Selection (key fields and what they set, other fields,
  connections, activity in the last minute). *Details* widens it to the full record. Links can be selected.
- **A hover card**, **Isolate**, and previous / next in the panel.
- **An event dock** along the bottom: activities and graph changes, with errors-only and pause.
- **A headset details panel**: the trigger selects and opens a paged panel (Summary, Fields, Links, Activity,
  Actions) beside the node, placed within comfortable distance and angle limits and turned to face the viewer, with
  previous, next and close; a hover tag replaces the head-locked tooltip. Not yet tried on a headset.
- **View models** (`src/client/viewmodel/`): selection, feed status, event log and Find, in plain TypeScript, read by
  the HUD.

- **Architecture tests** (`src/__tests__/architecture.test.ts`). They
  fail when the contract imports anything but `zod`, when the server
  imports client code, when rooms and sessions import each other, when
  the session core imports an adapter, or when source integration
  imports its consumers. They also fail on a source file nothing
  reaches, a runtime dependency nothing imports, an import whose case
  differs from the file on disk, or a retired name reappearing. Client
  imports of server code are listed in a baseline that may only
  shrink.
- **An ESLint warning for client imports of server code**, so editors
  flag them.
- **CI on Linux** (`.github/workflows/ci.yml`): lint, both typechecks,
  tests and the client build.
- **Land and country borders on the map table and globe.** Two Natural Earth 1:110m assets join the catalogue:
  `ne-110m-land`, drawn by a new `areas` foundation primitive as a translucent fill between the surface and the lines,
  and `ne-110m-borders`, the borders countries share. A foundation line set can be `style.dashed`.

### Changed (BREAKING)

- **Apache License 2.0 instead of MIT.** The README and `package.json` named MIT; the project, its examples and the
  sample floor plan are now under the Apache License 2.0, in `LICENSE`, with the copyright notice in `NOTICE`.
- **The server listens on `127.0.0.1` by default.** It used to listen on every interface. Set `EVENTSGRAPH_HOST`
  (`0.0.0.0`, or a LAN address) to reach it from a headset or another device; the server warns at startup when it is
  reachable from the network. Vite's dev proxy targets `127.0.0.1:8050`.
- **Contract 5.** `runAction` takes `by: 'assistant'`, and the assistant's actions have their own budget (2 running,
  2 a second) so they never use up the viewer's; audit lines name `assistant`. The model proxy's events are part of
  the viewer protocol. Sources may declare 2 to 5; viewers on contract 4 are refused with the version message.
- **The viewer protocol.** Requests and answers are acknowledged
  Socket.IO events; requests are objects, not JSON strings.

  | Before | Now |
  | :-- | :-- |
  | `getGraphFeed` (JSON string) | `openFeed` (object), answered `{ ok: true, feed }` or `{ ok: false, reason }` |
  | `feedOpened` | the `openFeed` answer |
  | `graphMessage` | `feedMessage` |
  | `feedClosed`, `feedFailed` | `feedEnded { feed, status, reason? }` |
  | `closeStream` / `streamsClosed` | `closeFeeds`, answered `{ ok: true, closed }` |
  | `closeFeed` | `closeFeed`, now answered `{ ok: true }` |
  | `error` (for feed problems) | a refused `openFeed` answer |

  The server answers an open before the feed's first message.
- **Requests name an `oracle`, not a `collection`.** `isStream` and
  `requestId` are gone: the manifest says whether a context streams,
  and the open's answer names the feed.
- **MCP control tools** take and report `oracle` instead of
  `collection`; `open_feed` reports the feed id the viewer's page
  opened.

### Removed (BREAKING)

- **Contract v1.** `getGraphData` and `getGraphDataStream` are gone,
  with the `graphData` and `graphStream` events, v1 responses
  (`graphData` / `eventData` / `meta`) and the client's v1 → v2
  conversion. Every request opens a feed with `getGraphFeed` and is
  answered with contract messages; a context that does not stream sends
  one snapshot and completes. The client no longer adds links between
  nodes that a source did not link.
- **`contractVersion` on requests and on manifest contexts.** A remote
  source whose manifest names a version per context is now rejected.
- **`Link.id`.** A link is identified by its source and target only.
- **The BasicNetwork operations context**; BasicNetwork live replaces
  it.
- **The hand-written DummyData and BasicNetwork request forms.** Every
  context's form is generated from its manifest.
- **The Twitter oracle**, its five contexts, its request forms, icons,
  constants, build-time globals and environment variables, and the
  `twitter-v2` dependency. Requests for the `twitter` collection now
  fail with `Unable to find collection twitter`.
- **The `/api/graphdata` placeholder route and the unmounted
  `/api/test` routes.** The first answered with a fixed greeting; the
  others needed a MongoDB connection that nothing opened.
- **Removed an experimental third-party oracle connector** and all
  of its supporting code, constants, and environment variables. It
  was feature-flagged off by default and is no longer part of the
  project.

  Any external client still requesting that collection over
  socket.io will now receive an `Unable to find collection …`
  error. No replacement is provided.

### Removed

- **The bottom drawer** and its "ActiveType(s)" select: the legend's kind rows replace them.
- **The old 3D details panel, URL button, prev/next buttons and head-locked tooltip** (`NodeDisplay`, `VRPanel`,
  `NodeUrl`, `VRControlsUI`), and double-click's *active* toggle. The HUD and the headset panel replace them.
- **The `@seregpie/three.text-sprite` dependency**, which nothing uses any more.
- **The bundled Semantic UI stylesheet**, its icon fonts and flag images, which no markup used. The built CSS drops
  from about 529 kB to about 5 kB, and pages no longer fetch the Lato font from Google Fonts, so the Content
  Security Policy no longer allows `fonts.googleapis.com`. The few base rules the HUD relied on are kept in
  `style.css`, and the HUD renders as before. The unused `public/index.html` is gone too.
- The `src/server/README.md` and `src/client/README.md` boilerplate,
  which described MongoDB, Less and webpack.
- Source files nothing imported, including the MongoDB configuration
  and model, a request throttler, the client `Event` / `LinkEvent` /
  `Sound` classes, mock activity data and unused domain interfaces.
- Unused dependencies: `mongoose`, `immutable`, `limiter`,
  `troika-three-text`, `aframe-mouse-cursor-component`,
  `@types/react-redux`.
- `webpack.config.js` (the client builds with Vite), the root
  `.env.example` (nothing read its variables), and empty READMEs.
- The `window.InteractionModeManager` global.
- The server `Entity` / `EntityCollection` framework and the graph
  helpers only the Twitter oracle used.
- Client build-time globals nothing read (`__ENV__`,
  `__API_SERVICE_URL__`, `__API_BASE_PATH__`, `__MAIN_FONT_URL__`).

### Changed

- **Repeatable initial placement.** A new node's jitter is drawn from a generator seeded by the context and the node's
  id instead of `Math.random`, so the same feed loaded twice starts the layout from the same positions.
- **Coastlines and plate boundaries no longer look alike.** In the quakes views coastlines are near-white over a land
  tint light enough to keep quakes beneath it visible, and plate boundaries are orange and dashed.
- **Vite 8.** The client builds with Vite 8 and @vitejs/plugin-react 6, and Lightning CSS minifies the CSS. Node
  20.19 or later, or 22.12 or later, is required, as Vite 8 requires; Node 18 is no longer supported.
- **The desktop HUD rests during an immersive session.** While the scene covers the page (a WebXR session, or
  A-Frame's fullscreen fallback) the HUD keeps what it last showed instead of re-rendering out of sight, and catches
  up on exit. Its panels stay open and drafts are kept. View models and the headset panel are unaffected.
- **React 19.** The client runs on React 19.3 and its types. The HUD renders as before. An error the HUD's error
  boundary catches is now also reported by React itself in the console.
- **MUI 7.** The HUD uses @mui/material and @mui/icons-material 7.3, and renders as before. The Sources panel's
  request form stacks with `Stack` instead of the legacy `Grid`, and inputs take their attributes through `slotProps`
  instead of the deprecated `inputProps` and `secondaryTypographyProps`.
- **zod 4.** The contract and server schemas use zod 4.6.7, which fixes GHSA-mrhx-c7xc-m3w5 (memory exhaustion while
  validating oversized collections, in every zod before 4.6.6). Messages in validation errors are worded as zod 4
  words them.
- **Served manifests list effective fields.** `GET /api/oracles` narrows each context's `fields` to the operator's
  field policy, so a viewer no longer expects attrs that never arrive.
- **Single click selects and opens the Selection panel; double-click opens details** in the HTML panel. On a
  desktop, the 3D details panel and prev/next buttons no longer appear.
- **Sources and the room form** moved to a rail on the left.
- **The HUD sidebar** has an opaque background, a fixed width and no horizontal overflow; its toggle no longer covers
  the title, and HUD text meets WCAG AA contrast through one MUI dark theme instead of per-rule CSS overrides.
- **The connector spec is rewritten** around the current model: the
  graph contract, the three ways to provide data, the feed boundary,
  encoding profiles, the viewer protocol, agent control and rooms.
- **The README** says how to run Events Graph, where sources are
  configured, how the code is laid out, and what the checks enforce.
- **The client imports nothing from the server.** Its constants and
  text and number helpers live under `src/client/`; the architecture
  tests and an ESLint error enforce it.
- The scene's nodes, links and activities are the contract's types;
  `SceneFeed` applies feed messages to the scene, and the mapping layer
  between contract and scene is gone.
- Client nodes report `kind` rather than `type`, as the contract does.
- The session reports typed domain events (`FeedOpened`,
  `PayloadApplied`, `PayloadRejected`, `FeedEnded`); the socket
  transport and agent control subscribe to them.
- The client's `FeedClient` replaces `GraphDataService`: switching feeds
  closes the previous one without waiting, and messages from any other
  feed are dropped.
- **Every oracle passes the same feed boundary.** Built-in and remote
  sources alike get parameter checks against the manifest, contract
  validation within the configured limits, the attrs allow-list, a
  payload rate limit, and are given up on after repeated invalid
  payloads. A built-in context's allow-list is the `fields` its
  manifest declares; BasicNetwork live declares `status` and `weight`.
  Completion and errors are never rate limited, and a snapshot outside
  the contract ends its feed with an `invalid-snapshot` error.
- Sources send payloads without an envelope; the session alone assigns
  `feed` and `seq`. Remote sources keep full messages on their own wire
  so they can resume from `Last-Event-ID`.
- Built-in oracles are plain definitions (`defineOracle`), and
  `src/server/index.ts` composes the registry, sessions, socket
  transport, agent control and API router.
- **DummyData is a feed**: one snapshot of the chosen `variant`
  (`basic`, `request`, `singleNode`), then complete. Its mock graphs are
  stored in contract shape.
- Contract types lose their suffix (`NodeV2` → `Node`, `LinkV2` →
  `Link`, `ActivityV2` → `Activity`, `DeltaV2` → `Delta`); the wire
  keeps `contractVersion: '2'`.
- The benchmark drives the scene with contract messages.
- `src/server/.env.example` lists only the variables the server and the
  client build read.

### Fixed

- **A focus started by an agent or the assistant did not select the node.** The selection focused the same node
  again, and the scene blurred the node it was focusing, which cleared the selection; the camera still moved.
- **Views that fly on the desktop looked level from their home pose.** Routing and the floor plan now open, and go
  home, facing their home pose's target.
- **The assistant saw no sources before the first feed opened,** so it could not open one; the page reads them at
  start when the assistant is on.
- **The assistant's scene query took a field no node has as a valid sort or filter** and answered with arbitrary
  rows; it now refuses and names the fields the kind has, so the model can ask again.
- Intents and translated reads run by an agent are audited as the agent's, not the viewer's.
- **Served encodings listed a context's node and link rules twice** when a type's look had been taken from that
  context, so the legend showed every row twice.
- **Requests to unknown `/api` paths crashed the method check.** The
  route table and its middleware are replaced by one router built from
  the oracle registry; unknown paths get Express's 404.
- **Client tests are typechecked.** The client tsconfig covered only
  top-level files and their imports.
- **The client build on case-sensitive filesystems.** `app.tsx`
  imported `./EventsGraph` while the file was `eventsGraph.tsx`; it is
  now `EventsGraph.tsx`.
- The client `tsconfig.json` excluded `"./src/server "` (with a
  trailing space), which matched nothing.
- **Anchored the `server/` rule in `.gitignore`.** The unanchored
  rule was silently matching `src/server/` as well as the compiled
  output directory, so ~62 server source files — including the
  shared `logger.ts` and `domain/schemas.ts` — were never committed
  and `master`'s server typecheck failed. The rule is now
  `/server/`, anchored to the repo root.
