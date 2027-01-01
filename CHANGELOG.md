# Changelog

All notable changes to this project are documented here. This
project adheres to [Keep a Changelog](https://keepachangelog.com/)
conventions. An entry marked *Breaking* changes something that code or configuration written for an
earlier version relies on.

## [Unreleased]

### Added

- **`npm run build:demo`** builds a demo that needs no server, into `dist-demo/`, for any host that serves files. Each
  page runs its own shop, supply network, number cloud, mathematics and lessons in a web worker, through the same
  sessions, boundary and confirmation as the server's.

### Security

- **`ws` 8.23.4 in the lockfile,** past two advisories (GHSA-8862-65x6-997w, GHSA-25qv-j4h4-x525) about crafted messages that
  could tie up the server. It carries the server's live connections.

## [1.0.0] - 2027-01-01

### Added

- **`npm run demo`:** a small shop's services, running as their own system, break; you find the cause in the scene,
  agree to a restart, and watch the rest recover. `examples/shop-operations/` holds the system, the oracle that connects
  it, and how to put your own system in its place.
- **Start here.** Before anything is open, the Overview offers the first featured context on a card with one button.
- **A line says what the mouse acts on,** the scene or the panels, how to change it, and how to move.
- **`SECURITY.md` and `CONTRIBUTING.md`:** how to report a vulnerability, how to run the server safely, and how to
  contribute.
- **Reload the configuration without a restart.** The operator menu's *Reload configuration*, or
  `POST /api/operator/reload`, reads `sources.json` and the ontology file again: unchanged sources keep running,
  added ones start, changed ones are replaced, removed ones go, and views, assets, featured contexts and the operator's
  ontology are replaced. It answers with what changed and the gaps afterwards. Feeds already open on a replaced or
  removed source run on until they close, and its adapter is closed after the last. An invalid file refuses the
  reload and the running configuration stays.
- **A view can be framed.** `home.desktop: 'fit'` frames what is visible once the layout first settles, and *Home*
  returns there. A context with no view opens framed the same way, where before it opened at a fixed pose.
- **Agents can point the camera.** The MCP tool `set_camera` takes a position and a target, keeps them within the
  view's extent (or what is drawn), and answers with the pose used; `home` brings the camera back. `describe_scene`
  gives the camera's position, direction and bounds. It is refused in a headset.
- **Relation layers have an opacity.** A view's `opacity` on a `relation:<type>` layer is how its links are drawn,
  so a view can dim the relations it is not about, and the Layers panel has a slider on relation rows. A link of
  several relations draws each strand at its own relation's opacity.
- **The port contract as JSON Schema**, at `/contract/v9/` on a running server and in `public/contract/v9/`: the
  manifest, source messages, the intent request and its result, and the details document. `npm run
  build:contract-schemas` regenerates them, and a test fails when they fall behind the contract.
- **`npm run check-source -- <baseUrl>`** checks a remote source with the server's own adapter, boundary, graph rules
  and intent broker, and reports each refusal with its reason; exit 0 conforms, 1 refused, 2 unreachable.
- **Long reads documented.** In a streamable context, a long read answers at once with a message and sends its result
  on the feed (spec §4.6).
- **Read answers stay in the event log.** The text a read answers, whether the viewer, the assistant or a lesson
  asked, is listed in the events dock and in the entity's recent activity after its note has gone, within the same
  500 entries.
- **`?open=<oracle>/<context>&p=<JSON>`** shows a context in the request menu with its form filled in; the person
  still chooses *Get Graph*. The README lists every URL option.
- **`set_layers` for MCP agents**, which show, hide or solo the viewer's layers as the assistant and lessons do.
- **`GET /healthz`**, outside `/api` and its rate limit: whether the server is up and how many sources it can read,
  naming none.
- **Re-read sources.** `POST /api/operator/refresh` and the operator menu's *Re-read sources* read every source's
  manifest again without a restart and answer with the gaps afterwards; open feeds keep what they opened with.
- **Demo: Mathematics.** A new in-process oracle with one context per structure, each a pure domain model run by
  a player per viewer: the run sends a snapshot and plays as it opens, and `play`, `pause`, `step`, `back`,
  `restart` and `speed` are scene intents that move only the asking viewer's run. *Times tables on a circle* draws
  k → m·k mod n chord by chord on a clock face; *Growth race* climbs n, n log₂ n, n², 2ⁿ and n! to n = 100, exact
  where whole and placed by log₁₀, marking each overtaking. Its types have identity slots in the system ontology.
- **Number lines and plots in the number cloud.** Each number carries its value, the primes up to it, its departure
  from n / ln n and its Ulam spiral cell. New views: *Levels over a line*, *Ulam spiral*, *Prime count* (over the
  estimate as a reference curve) and *Prime count against its estimate*; its number lines are earned (below).
  *Factor* also answers the primes up to a number and its departure from the estimate.
- **Ground for numbers (contract 8, optional keys).** An axis generates its ticks from its domain
  (`generate.ticks`: a step, decades, minor marks, and plain, words or power labels), capped at 400; an axis or grid
  can pass through the origin (`through`); a cartesian grid can stand upright (`plane: 'xy'`); polar spaces get
  spokes (`shells` on the `angle` axis) and a grid of rings and spokes; `lines` and `labels` draw in cartesian and
  polar spaces as values of the axes `generate.on` names, and a label asset may place a label by `at`.
- **Reference curves and landmarks.** `npm run build:reference` computes x / ln x for 2 to 20,000, the line y = x,
  and landmark labels for powers of ten, as Events Graph's own assets in the catalogue.
- **Predict, then reveal.** A lesson step can ask the learner to click in a flat view; the ground pick and inverse
  placement read the point as the view's axis values, the step's intents reveal the answer, and the result is the
  viewer's own occurrence, `ok` within the step's tolerance and `warning` outside it, stated in the learner's terms
  (a bin's name, a power of ten). The step clears the selection first. *Why a bell curve* and the new *How big is
  2²⁰?* use it. Lesson steps can also wait until the scene holds so many nodes of a kind.
- **More structures in Demo: Mathematics:** *Prime intervals* (expand and collapse, per viewer), *Stern–Brocot
  tree*, *Pascal's triangle mod m* and *Collatz tree*.
- **Graph algorithms** over any graph shown: breadth-first search, shortest path and spanning tree, arriving as the
  viewer's own occurrences and staying marked until cleared.
- **Labels give way** to labels they would overlap on screen, so crowded nodes are labelled in turn by priority.
- **The assistant cites every exact value** it states, from a read's answer or the scene data; `npm run
  eval:assistant-math` checks this on exact questions against a local model.
- **Scene actions in the HUD.** The context panel's *Scene* section lists the open context's reads on the whole
  scene in declaration order, a button for one with no parameters and a menu for one enumerated parameter; the
  headset's Layers page lists the same. The mathematics contexts' playback runs from here, and *Multiplier* redraws a
  times table with another m for the asking viewer only.
- **Lessons.** `GET /api/lessons` serves narrated lessons, Events Graph's own merged with the operator's
  `src/server/lessons.json` by id; the left rail's *Lessons* panel walks their steps, each applying a view, layers, a
  focus and intents, and lists what a step names that the scene lacks. Built in: *The sieve*, *Times tables* and *Why
  a bell curve*. The assistant can show, hide and solo layers (`set_layers`).
- **Travel between views.** Changing the view moves each body to its new place over 900 ms; the camera then turns to
  the selected node. Data arriving still places bodies at once.
- **Sieve of Eratosthenes** in Demo: Mathematics: the sieve over 2 to N per viewer, in rows of ten, each composite
  linked to the prime that crossed it out, with types of its own.
- **Emergence in Demo: Mathematics.** *Random graph* grows a graph edge by edge (uniform), by preferential
  attachment or by shortcuts across a ring, with components kept by union–find; *By component size* lifts the giant
  component out of the rest, and joins of large components and the first component past half the vertices are
  notable. *Galton board* drops balls into stacked bins beside each bin's expected binomial count for the balls
  dropped so far, drawn as an `Expected` type of its own. A player can send a second's steps as one delta, which the random graph does.
- **Earned number lines.** `value` joins the coordinates (contract 8, an optional value). When at least half of what is
  shown carries one, the viewer offers *Number line*, and *Number line (log)* when every value is positive and spans
  more than two decades, each fitted to what was shown when earned and held for the context, every body held on the
  line, and the context's relations hidden until shown. The number cloud's value is such a coordinate, so its
  number lines are earned rather than declared and fit each size.
- **Featured contexts.** `GET /api/featured` lists the contexts the request menu offers first, as the *Featured* source;
  `featured` in `sources.json` replaces the list. Entries naming a context that is not served are
  left out with a log line, and a viewer that gets 404 from an older server shows no featured group.
- **Sound from meaning.** Every activity's cue is chosen by what it means: two notes for notable and three for major,
  their interval by outcome (consonant, open, or dissonant and rough), falling for an onset and rising for its
  recovery, louder with magnitude, in the voice of its node's type. Routine activity is a quiet background of grains,
  and a soft bed when busy. Six synthesised timbres replace the buzz every activity made; a major cue always gets a
  voice, a flood of notable cues is summarised, and the background ducks under a major cue.
- **Acknowledgement.** A major occurrence repeats until you acknowledge it: by selecting its node, from the status
  bar's "major waiting" chip, from its row in the event log, from the headset's Layers page, or when its recovery
  arrives. The event log marks onsets ↓ and recoveries ↑, with the onset each recovery answers.
- **Sound controls.** Mute, volume, major cues only, and the background on or off, in the status bar and on the
  headset's Layers page, remembered in the browser. The legend lists every cue a context can sound, with a play
  button. Events Graph has its own cues for a first snapshot, a lost and regained connection, a refused payload and
  an action's answer.
- **Ground roles.** A view's colours may name a ground role, which the theme gives a value; the built-in sources'
  maps, floors and shells now do, and name no colour of their own.

- **Who reports this.** Every node a World sends carries its provenance, and browser composition writes the same
  shape with each source it reads as one more source, in place of `via`. A node reported by fewer sources than its type shows a mark per reporting source in
  its facet band; a disputed one, a warning mark in the band's last position; one known only by reference, an
  unfilled core. Nothing shows at normal. A quake reported by one agency shows that agency's mark, where it had a
  third hue for "both"; the legend lists the marks under *Reported by*. The ontology may name `sources`, each with a
  label and an identity slot.
- **The facet catalogue.** `src/contract/facets.ts` lists what a carrier can show, each facet with its ingredients,
  prerequisites and slot; a carrier has a facet when every ingredient is present (`facetsOf`), and no source names
  one.
- **What an occurrence means.** An activity kind or occurrence type may declare its `salience` (routine, notable,
  major, or from a field by thresholds), `direction` (onset or recovery), the kind it `pairs` with, and the field it
  measures itself by. A pulse is larger and lasts longer with each tier, and a magnitude grows it within its tier
  only. The built-in sources declare theirs: a hub closing or a supplier failing is major, a large quake notable or
  major by its magnitude.
- **Changes of health as occurrences.** A delta that worsens a node into warning or critical pulses as an onset and
  enters the event log; a return to ok, as its recovery. A source's own occurrence for the node within two seconds
  replaces it. An entity type's `transitions` may raise them to major.

- **Every built-in source but the number cloud is drawn from meaning.** The basic network, the earthquake world, the
  supply network and routing have no profile: one legend, one look, generated from the grammar. A node kind declares
  its `magnitude`; a link kind its `closeness`. Node repulsion follows drawn size and a link's rest length its
  relation type's closeness, with the operator's numbers on a type winning. Particle speed no longer varies; an
  activity's magnitude sizes its particle, and a warning or error pulse is larger and lasts longer.
- **Fill by a nominal property.** Curation may name one property per type as its `fill`, each value with an identity
  slot: a routing network shows its relation to the focus, a composite number its smallest prime factor.
- **No built-in source has a profile.** The number cloud is drawn from meaning too, its numbers sized by divisor count;
  divisor links take one colour, with the prime in the panel.
- **Drawn from meaning.** A context without an encoding profile is drawn from what its data means, the same way for
  every source: each type in its identity colour, size from the type's magnitude, rings from health, activities in
  their node's colour unless their outcome is a warning or an error. Its legend is generated from the grammar
  (`src/client/viewmodel/expression/grammar.ts`), which the laws test row by row.
- **Earned map and globe.** Once at least half of what is shown carries a latitude and a longitude, the viewer offers
  a *Map* and a *Globe* (with *Network* to go back), whoever the data came from and whatever its fields are called.
  A context's own views with the same ids patch them.
- **Field meaning and prominence apart.** A field's `role` says what it means (`health`, `group`, `position`,
  `identifier`, and now `magnitude`); `show` says how prominent it is. A position field may name its `coordinate`
  (latitude, longitude, height, level, time); a magnitude its `scale` and `domain`. A node kind may list its
  `fields`. Optional keys: contract version 6 is unchanged.
- **Identity slots.** Entity and relation types may declare an `identity` slot; without one, a stable hash of the
  name places them. The system ontology declares a slot for every built-in type, so no two types in one context look
  alike. The theme gains an identity palette of eight colours outside every reserved hue, and ground colours.
- **Your own types.** Bindings added in the browser may come with an ontology: the types they produce and what each
  field means, applied for that viewer only, beneath the deployment's.
- **Selection halo.** A selected node keeps its own colour and health ring and gains a halo outside its edge in the
  focus colour, which nothing else uses. It replaces the orange fill, which hid the node's colour and sat near
  identity and ground colours.
- **Themes.** `src/client/theme/` holds the dark theme in the W3C Design Tokens format (2025.10): a value for each
  colour role. View models name roles and never values; encoding and the HUD resolve them. A test checks every theme
  against the colour partition: each reserved role inside its hue range in OKLCH, the neutral role without hue.
- **Gaps for the operator.** `GET /api/operator/gaps` lists fields said by key alone and activity kinds without an
  outcome: what the served manifests leave viewers to guess. The *Operator* menu lists them.
- **Pattern checks.** The architecture test keeps the theme out of view models and the engine, and holds the colours
  and sounds in built-in sources, and colour values in generic client code, to counts that may only fall. Law tests
  check that merging does not depend on arrival order; a parity test lists what each built-in profile still needs
  before it can go.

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

### Changed

- **The assistant is in the HUD unless `ENABLE_ASSISTANT=false`.** It contacts no model until its panel is first opened.
- **The assistant proposes a change when asked for one,** on the write's card, rather than asking in words first, and
  reports only what the source answered.
- *Breaking.* **The Internet routing source is off unless `EVENTSGRAPH_ROUTING=on`.** It calls public services whose
  terms the operator should read first.
- **The page opens on the panels,** so the first click on one works; clicking the scene gives it the mouse. Choosing a
  result in *Find* leaves the mouse on the panels, and leaving *Find* without a choice gives it back to whatever had it.
- **Featured leads with live systems:** the supply network's port closure, live earthquakes and the basic network, then
  the times tables. *Dummy data* is labelled *Sample layouts*; its id is still `dummydata`.
- **Node 20 is no longer supported.** It reached its end of life in April 2026. Events Graph needs Node 22.13 or later
  in the 22 line, or 24 or later, and CI runs 24.
- **The README opens with what Events Graph is and the idea behind it.** Its known gaps are
  now in `docs/LIMITATIONS.md`, shortened to what affects someone using it.
- **The sample data's service icons are new SVGs**, drawn for this project. They replace seven PNGs with no recorded
  source.
- **The camera no longer jumps after a graph loads.** A `fit` view whose space places every node inside its extent
  (a cartesian space pinning x, y and z to ranges, a globe or table whose radius stays within 0 to 1, or a polar disc
  with an angle and a radius range) is framed by its extent at once, without waiting for the layout. Any other `fit`
  framing eases the camera over instead of snapping it. Once the viewer moves the camera (a drag, a key, a gamepad
  or touch, not a click), the framing stops where it is, or never starts, and only sets *Home*. Framing allows for
  the width the panels leave.
- **The camera centres on what the panels leave uncovered.** On a desktop the projection is offset to the part of the
  scene between the left and right panels, so the gaze reticle, framing, picking and the hover card under pointer
  lock line up with what the viewer sees, and follow the panels and the window as they open, close and resize.
- **No WebGL warnings while a graph loads.** The loading text drew its percentage, and its animation before the first
  tick, as sprites with empty text, whose zero-width canvases WebGL refused (`texSubImage2D: no canvas`); those
  sprites are now hidden until they have text. Starting the loader again while it runs no longer adds a second timer.
- **One reticle in scene focus.** The page's own CSS ring at the window's centre is gone; it stayed there while the
  gaze reticle moved, so scene focus showed two.
- **Switching between HUD mode and scene focus shows and hides the mouse cursor entity**, found by its
  `rayOrigin: mouse`. It took the first element with a `cursor`, which was the gaze reticle, and left the mouse cursor
  alone. The reticle is added to the camera once only.
- **The connector spec is at `docs/CONNECTOR_SPEC.md`**, moved from `docs/instructions/ai/`.
- **Contract 9: writes behind a confirmation.** A write intent runs once a person agrees to the source's own
  `confirm` text, which the server fills in from the target and parameters (`{label}`, `{kind}`, `{attrs.<key>}`,
  `{params.<key>}`, as plain text) and binds to a single-use token that expires after 60 s. The viewer sends
  `confirmIntent` or `cancelIntent`; nothing in the confirmation can change what runs. Only remote sources write, and
  only intents the operator lists in the new `actions.allowWrite`, empty by default. Each request carries a fresh
  `Idempotency-Key`, and a session runs one write at a time. Agents never start a write, lessons never run one, and
  the in-app assistant can only propose one with `propose_write`, which the viewer agrees to or declines on the same
  card. A composite refuses a member's read its operator treats as a write. Write audit lines add `confirmed`,
  `idempotencyKey` and a hash of the text agreed to. Viewers on contract 8 must reload; sources declaring 2 to 8 keep
  working. The example remote source adds an `acknowledge` write that answers a repeated `Idempotency-Key` with its
  first answer, and `check-source` never runs writes.
- **Every read can be asked from the HUD.** A read that declares `params`, on a node, a link or the scene, opens a
  form built from its schema, under the panel's buttons or the Overview's *Scene* section; the values are checked as
  the server checks them, and a refusal stays on the form. Scene reads whose parameters are not a single enumeration
  were left to the assistant and agents. The headset says *open on desktop* for these reads. The request menu's form
  and these share one `ParamsForm`.
- **`recent_events` lists the text reads answered**, as `entry: message`, with the read, the entity it was asked of,
  and who asked; on the MCP tool too.
- **One deadline for reads.** The server waits at most 30 s for an intent's answer (`ACTION_DEADLINE_MS`), then
  aborts the source's request, answers the viewer that the source did not answer, and audits the run as `timed out`;
  the viewer waits 5 s longer, so page and audit log agree. Before, the viewer gave up after 20 s while the server
  could wait up to a source's `timeoutMs`. A source that answered an intent slowly but within its own timeout now
  has 30 s; long work belongs in a query or a feed. MCP intents are aborted the same way.
- **Remote sources learn who asked.** An intent request carries `EventsGraph-Caller: viewer | agent | assistant`; the
  body is unchanged, so a source can ignore it.
- **The page starts with one request.** `GET /api/bootstrap` gives the oracles, featured contexts and lessons in one
  body; later re-reads still use `/api/oracles`.
- **The spec says what a field policy serves.** A context that declares no field list is served none.


- **Curation's gaps report what would close them.** A field policy narrows a context's declared fields and no longer
  stands in for a declaration, so a context that declares none gains no inferred field gaps and no ontology
  properties from the policy. A dropped profile channel says what replaces it (`instead`). Types one context shows in
  the same identity colour come with the free slots and a proposed slot for each type but one, never applied; a
  declared identity slot past the palette's 8 is reported as a `wrapped` gap. The spec states the palette's size, the
  wrapping and that a domain given high to low inverts.
- **Views for MCP contexts.** An MCP source's context in `sources.json` may declare `views`, served as its own; the
  operator's view overlays apply to it as to every source.
- **The assistant reads each read's parameters.** The context it is shown gives one example call for every read that
  takes parameters, built from the read's schema, and `list_sources` returns each read's parameters. A read missing a
  required parameter, or given one of the wrong type, is refused before the viewer is asked to approve it, and the
  refusal shows where the value goes. A turn ends when the model repeats a call that was refused, and a turn stopped
  by its budget lists what was refused. The MCP tool `run_intent` points agents to `list_oracles`.
- **The request menu in two steps.** A viewer chooses a source, then one of its contexts, so neither list runs
  past the panel; a source with one context chooses it, and each menu is at most half the window tall.
- **Contract 8: provenance is a node field.** Who reports a node, whether fewer sources report it than its type,
  what they dispute, and whether it is known only by reference travel as `provenance` on the node.
- **Contract 8: intents are the one declaration.** A context declares `intents`: what a viewer or agent may ask of a
  node, a link or the scene, with its type, condition, link, parameters and result. The viewer sends `runIntent`, and
  the agent tool `run_intent` runs any read intent on a node, a link or the scene; `run_action` is gone. An older
  source's `actions` are translated to intents at the port, losing nothing, and the remote protocol's endpoint keeps
  its path. The example remote source declares intents.
- **The operator's say over facets.** An entity type may withhold facets, require them, and pair a role several of
  its fields share with the one that carries it. The operator's gaps list a required facet a type cannot earn (with
  the contexts that could supply the missing role), a role several fields share with no pairing, and types one
  context shows in the same identity colour.

- **Contract 7: no encoding profiles.** Sources say what their data means and Events Graph draws and sounds it; a
  source can no longer choose colours or sounds. A source declaring version 7 with an `encoding` is refused. Older
  sources (versions 2 to 6) keep working: at the port, a size rule for one kind becomes that kind's magnitude, and
  every other profile channel is dropped, logged once and listed in the operator's gaps. Every served manifest and
  message says version 7, and the viewer refuses a server on another version.
- **Native colours only where marked.** A node's own `color` is drawn only for types the operator marks with
  `nativeColours`.
- **Layout on types.** The operator's fixed repulsion and rest length move from a type's `encoding` to `layout`; an
  older operator ontology is translated when it loads.
- **The example remote source** speaks contract 7 and says what its data means instead of sending a profile.
- *Breaking.* **Apache License 2.0 instead of MIT.** The README and `package.json` named MIT; the project, its examples and the
  sample floor plan are now under the Apache License 2.0, in `LICENSE`, with the copyright notice in `NOTICE`.
- *Breaking.* **The server listens on `127.0.0.1` by default.** It used to listen on every interface. Set `EVENTSGRAPH_HOST`
  (`0.0.0.0`, or a LAN address) to reach it from a headset or another device; the server warns at startup when it is
  reachable from the network. Vite's dev proxy targets `127.0.0.1:8050`.
- *Breaking.* **Contract 5.** `runAction` takes `by: 'assistant'`, and the assistant's actions have their own budget (2 running,
  2 a second) so they never use up the viewer's; audit lines name `assistant`. The model proxy's events are part of
  the viewer protocol. Sources may declare 2 to 5; viewers on contract 4 are refused with the version message.
- *Breaking.* **Contract 6: several relations on one link.** A link may carry `kinds`, every relation type joining its pair,
  starting with its `kind`. A World merges a pair's relations into one link, kinds in name order. The viewer draws up
  to four as strands side by side across the line of sight, each in its kind's look and hidden with its kind's layer;
  the panel names every relation. Sources may declare 2 to 6; viewers on contract 5 are refused with the version
  message.
- *Breaking.* **The viewer protocol.** Requests and answers are acknowledged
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
- *Breaking.* **Requests name an `oracle`, not a `collection`.** `isStream` and
  `requestId` are gone: the manifest says whether a context streams,
  and the open's answer names the feed.
- *Breaking.* **MCP control tools** take and report `oracle` instead of
  `collection`; `open_feed` reports the feed id the viewer's page
  opened.
- **No meaning from a kind's name.** An activity kind that declares no outcome is ok, whatever it is called; the event
  log and the selection panel follow its declared outcome. Sources that mean error declare it.
- **Colours by identity, not by arrival.** Group, link and hull colours come from identity slots by a stable hash of
  the value, so they no longer change with what arrived first.
- **The floor-plan sample** names each device type as a type (Rack, Switch, Access point and so on) and has no
  profile: it is drawn from meaning.
- **The earthquake world's map view** is `map`, so it patches the earned map; operator overlays that named `table`
  name `map`.
- **The explosion sound plays only when a graph first loads.** No built-in activity plays it: quakes' new quakes,
  the supply network's stock-outs and hub closures, and the basic network's errors keep their pulses without it.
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

### Removed

- **The audio files, and images and fonts nothing used.** None of the audio had a recorded licence. The viewer
  synthesises its cues; `INIT_GRAPH_LOAD_SOUND_URL` still plays a sound of the operator's own when a graph first
  loads.
- The profile path in the viewer: `createProfileEncoding`, the profile legend, the decorator that added meaning over
  a profile, and the buzz every activity made.
- *Breaking.* **Contract v1.** `getGraphData` and `getGraphDataStream` are gone,
  with the `graphData` and `graphStream` events, v1 responses
  (`graphData` / `eventData` / `meta`) and the client's v1 → v2
  conversion. Every request opens a feed with `getGraphFeed` and is
  answered with contract messages; a context that does not stream sends
  one snapshot and completes. The client no longer adds links between
  nodes that a source did not link.
- *Breaking.* **`contractVersion` on requests and on manifest contexts.** A remote
  source whose manifest names a version per context is now rejected.
- *Breaking.* **`Link.id`.** A link is identified by its source and target only.
- *Breaking.* **The BasicNetwork operations context**; BasicNetwork live replaces
  it.
- *Breaking.* **The hand-written DummyData and BasicNetwork request forms.** Every
  context's form is generated from its manifest.
- *Breaking.* **The Twitter oracle**, its five contexts, its request forms, icons,
  constants, build-time globals and environment variables, and the
  `twitter-v2` dependency. Requests for the `twitter` collection now
  fail with `Unable to find collection twitter`.
- *Breaking.* **The `/api/graphdata` placeholder route and the unmounted
  `/api/test` routes.** The first answered with a fixed greeting; the
  others needed a MongoDB connection that nothing opened.
- *Breaking.* **Removed an experimental third-party oracle connector** and all
  of its supporting code, constants, and environment variables. It
  was feature-flagged off by default and is no longer part of the
  project.

  Any external client still requesting that collection over
  socket.io will now receive an `Unable to find collection …`
  error. No replacement is provided.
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

### Fixed

- **The scene follows the browser window's size.** Resizing the window left the scene at the size it had when the page
  loaded.
- **The Selection panel and Details name activity in the source's words** (*Health worsened*, not `healthWorsened`).
- **An assistant's proposal is titled by the open source's own action,** also when two sources use the same id for
  different ones.
- **A model's reasoning could appear at the start of an answer.** Gemma can open its reasoning after a tool result even
  with thinking off; it is kept out of the answer up to its mark or, without one, up to the last paragraph.
- **The assistant could propose the same change twice for one question,** and report the second refusal as the outcome.
  A change is put to the viewer once per question, whether they agree or decline.
- **A tool call the model writes as text is not shown as an answer.** It is told that nothing ran, once, and never has
  the text run for it.
- **The assistant runs the read that answers an exact question** instead of only offering to.
- **A hover card stayed up after Escape.** Leaving the scene for the panels while pointing at a node or link left its
  card on screen, following the pointer. The hover now ends with scene mode.
- **A GET for an unknown path is answered with a 404.** The server logged it and never replied, so the request hung
  until the client gave up.
- **Swatches were drawn darker than the nodes.** The HUD read the scene's linear-light colours as sRGB; it now converts
  them, so a kind's swatch is its nodes' colour.
- **Health rings were drawn lighter than the HUD showed them.** The scene blends colour in linear light, but ring
  colours reached it as sRGB values, so a critical ring looked salmon in the scene and red in the legend. The theme
  now gives the scene linear-light values, and a test checks the ring against the colour the HUD shows.
- **One source's colours replaced another's for a kind both named.** A context's colour rules became the shared look
  of every type it named, and the first source listed won in every other context that used the same name: in a
  World with `supplies` links, the supply network's colours replaced its own. A source's rules now apply in its own
  contexts only; a look every context shares comes from the operator's ontology.
- **The legend listed colours that were never drawn.** A rule whose colour a later rule with the same match replaces
  no longer has a row, so a kind is listed once, in the colour on screen.
- **Two relation types between the same two entities broke a World's graph.** The World kept both, but each became a
  link on the same pair: the session refused the snapshot, and a delta kept only the later relation. They are now one
  link with both kinds.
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

### Security

- **Dependencies past their advisories.** `socket.io-client` 4.8.4 (`ws` 8.23), `@typescript-eslint` 8.76 (`minimatch`
  11), `cross-spawn` 7.1 and `semver` 7.8 in the lockfile, and overrides for what has no upstream fix: `got` 11.8 under
  `nice-color-palettes` (only its update script uses it) and `minimatch` 11 under `nodemon`. The example MCP source
  asks for `zod` 4.
- **`hono` 4.13.28 and `parse5` 8.1.1 in the lockfile.** `hono` arrives with the MCP SDK; its advisory
  (GHSA-fchq-xxfc-3c5m) concerns the AWS Lambda adapters, which nothing here loads. `parse5` serves only the DOM the
  tests run in (GHSA-wp8c-jm64-5g84).
