# Events Graph

A 3D and VR interface for graph data that changes while you watch. Sources send a graph, then changes and live
activity; Events Graph lays it out in space, draws activity as particles and pulses with positional sound, and lets
people move through it on a desktop or in a headset, alone or together in a shared room.

## Run it

Requires Node 20.19 or later, or 22.12 or later; CI runs the Node version in `.nvmrc`.

```sh
npm install
cp src/server/.env.example src/server/.env   # adjust as needed
npm run dev                                   # server on :8050, client on :3000 with hot reload
```

Open <http://localhost:3000> and pick a source, then one of its contexts, from the request menu. *Featured*, the
contexts the server features, is the first source and is shown before any choice.
`npm start` builds the client and serves everything from the server instead.

`GET /healthz` answers whether the server is up and how many sources it can read, outside the API's rate limit, for
a probe. With `EVENTSGRAPH_OPERATOR_TOKEN` set, the operator menu's *Re-read sources* (or
`POST /api/operator/refresh`) reads every source's manifest again without a restart, and *Reload configuration* (or
`POST /api/operator/reload`) reads `sources.json` and the ontology file again, adding, replacing and removing sources.
Feeds already open keep running as they were until they close.

The server listens on `127.0.0.1` only. To reach it from a headset or another device on the LAN, set
`EVENTSGRAPH_HOST=0.0.0.0` (or the machine's LAN address) in `src/server/.env` and use `npm start`; the server then
warns at startup that it is reachable from the network.

URL options:

- `?open=<source>/<context>&p=<JSON>` shows a context in the request menu with its form filled in; you still choose
  *Get Graph* (spec, §4.7).
- `?view=<id>` picks one of the context's views when it opens.
- `?room=<name>&name=<you>` joins a shared room.
- `?agent` lets an MCP agent drive your scene (spec, §8).
- `?operator` offers the operator's sign-in in the status bar (spec, §5.3, operator controls).
- `?bench=` runs the renderer benchmark, and `?perf=<seconds>` records frame times while a context runs (both in
  `src/client/bench/README.md`).

### The in-app assistant

With `ENABLE_ASSISTANT=true` in `src/server/.env` (read at build time), the HUD's left rail has an assistant that
explains what the scene shows, including what the live stream brought (the last 500 entries of the event log), and
moves around it: focus, filter, switch views, and, after asking you, run a read or open another context. It can
propose a write, which runs only if you agree on the write's card. It runs on a model you bring:

- **Ollama or LM Studio on your computer.** The page finds them at `127.0.0.1:11434` and `127.0.0.1:1234`; nothing
  leaves the computer. `ollama pull gemma4:26b` gives the model the assistant was measured with. A page served from
  another origin than `localhost` needs that origin in `OLLAMA_ORIGINS`.
- **The server's model proxy**, for a headset or another device on the LAN: set `EVENTSGRAPH_ASSISTANT_MODEL_URL` and
  `EVENTSGRAPH_ASSISTANT_MODEL` (see `.env.example` and the spec, §7). Questions and scene text then go to the server
  and on to that model, with the operator's key if any.
- **OpenRouter, with your own account.** Sign in from the panel (OpenRouter makes a key with the spending limit you
  set) or paste a key, then choose a model that takes tools. The key stays in the browser: in memory, or until the tab
  closes if you ask. Questions and scene text, including data you added yourself, go to OpenRouter and the model's
  provider.

View changes can be undone from their chips; reads and opening a context wait for your approval, and a read missing
a parameter it needs is turned back before it reaches you. An answer stops early if the model repeats a call that was
turned back, and says what was. Each answer has a trace of its model and tool calls. `npm run eval:assistant` runs the live evaluation against a local Ollama; it is
not part of CI, and its options are at the top of `scripts/assistant-eval.mjs`.

## Sources

Seven sources are built in:

- `dummydata`: fixed graphs, and equipment on a sample floor plan.
- `basicnetwork`: a mock network that changes while it streams.
- `routing`: the Internet's routing around one network (`EVENTSGRAPH_ROUTING_FOCUS`, an AS number; GÉANT, AS20965,
  by default), from CAIDA AS Rank, RIPEstat and RIS Live, which it calls while a viewer has it open. Networks sit on
  tier floors by customer-cone size, or on rings by hops from the focus, with country hulls and live route trails
  (spec, §5.3).
- `quakes`: live earthquakes from the USGS and the EMSC, matched into one quake per event and placed at their depth
  on a map table, or on a globe with `?view=globe`. It is configuration, not code
  (`src/server/sources/builtin/quakes.json`), and calls both agencies' public APIs while a viewer has it open. A quake
  keeps its id when the agencies' reports are matched or one agency is disconnected. *Quakes nearby* is an intent
  that asks both agencies and adds what they find to that viewer's scene only. Disconnecting and reconnecting an
  agency are operator controls (spec, §5.4). The shared merge rules and stable ids are in `src/compose/`.
- `supplynetwork` (*Demo: Global supply network*): a synthetic consumer-goods supply network on real geography,
  generated in the server from a seed, so it needs no network and repeats exactly. Suppliers in three tiers, plants,
  ports and airports, DCs and stores, at four sizes from about 1,850 to about 18,000 sites. Goods flow as
  activities; storylines close the busiest named port, fail a sole-source supplier or spike demand in Europe, and
  *tour* plays all three in about eight minutes. Viewers of the same size, story and seed share one world. *Impact*
  on a site answers what depends on it, how much is in trouble and when the first stock runs out. The operator menu
  closes and reopens named hubs, fails suppliers, spikes demand and recovers everything in every running world.
  Views: map table (default), globe, tiers and a free network layout. Places come from Natural Earth through
  `npm run build:demo-places`; the company, suppliers, stores and figures are invented.
- `numbercloud` (*Demo: Number cloud*): mathematics, not measurements. Every integer from 2 to N, each linked to
  n/p for every distinct prime p dividing it, at four sizes: N of 2,000, 5,000, 10,000 or 20,000 (up to 19,999
  nodes and 47,864 links). Primes are the floor and have no down-links. Colour follows the smallest prime factor,
  size and label priority the divisor count, so the labels land on the most divisible numbers. Two stories:
  *walks* divides random composites by a prime factor, hop by hop, down to a prime; *sieve* replays the sieve of
  Eratosthenes over the cloud. Views: a free *Cloud* layout (default), *Levels* by number of prime factors, the
  *Spiral* (Sacks spiral, r = √n, θ = 2π√n), which pins every node so it appears without a layout run, *Levels over
  a line*, the *Ulam spiral* (flat, opening on the primes, whose diagonals show at the larger sizes), *Prime count*
  over the estimate n / ln n drawn as a reference curve, and *Prime count against its estimate*, where height 0 is
  the estimate. Each number's value is a number-line coordinate, so the viewer also offers a *Number line* and a
  *Number line (log)* fitted to the size shown. *Factor* on a number
  gives its factorisation, divisors, divisor sum, totient, abundance, the primes up to it and its departure from
  n / ln n.
- `mathematics` (*Demo: Mathematics*): mathematical structures generated in the server from params, so they need no
  network and repeat exactly. Each viewer gets their own run, which plays as it opens; play, pause, step, back,
  restart and speed are scene intents, in the context panel's *Scene* section. *Times tables on a circle* joins each
  residue mod n to m times itself, chord by chord, on a clock face with twelfths of n marked: m = 2 draws a
  cardioid, 3 a nephroid, and *Multiplier* redraws the viewer's own run with another m. *Growth race* climbs n, n log₂ n, n², 2ⁿ and n! from n = 2 to 100, each placed by its power
  of ten and held exactly (100! has all 158 digits), with every overtaking marked. *Random graph* grows up to 5,000
  vertices edge by edge (uniform), by preferential attachment or by shortcuts across a ring, and *By component size*
  shows the giant component rising out of the small ones once the edges pass about half the vertices. *Galton
  board* drops up to 10,000 balls through up to 20 rows of pegs into stacks, each bin's expected binomial count for
  the balls dropped so far beside it as an *Expected* body of its own. *Sieve of Eratosthenes* crosses out multiples
  over 2 to N (up to 2,000) in rows of ten, revealing each number only when the sieve reaches it. *Prime intervals*
counts the primes below ten million in intervals each viewer expands and collapses. *Stern–Brocot tree* hangs every
fraction over a log number line; *Pascal's triangle mod m* holds every entry exactly and colours it by remainder (m = 2
draws Sierpinski's triangle); *Collatz tree* joins the starts' trajectories into one tree falling to 1, and says the
conjecture is unproved. The request menu
  features the times tables, the growth race and the Galton board.

**Lessons.** The left rail's *Lessons* panel walks through a narrated sequence of steps over one context, each step
choosing a view, layers, a focus and intents to run, with text that stands without the picture. A step can wait for
the scene to reach a point, and can ask the learner to predict by clicking in a flat view before the answer is
revealed and checked. Four are built in: *The sieve*, *Times tables*, *Why a bell curve* and *How big is 2²⁰?*. The
Overview's *Graph* section runs a breadth-first search, a shortest path or a spanning tree over whatever graph is
shown. An operator adds or replaces lessons in `src/server/lessons.json`
(template: `src/server/lessons.example.json`; spec, §7). Changing the view, from the panel or a lesson, moves bodies
to their new places instead of jumping, and the camera then turns to the selected node.

Others are configured, not compiled:

- **Remote sources** speak HTTP and server-sent events from their own process, in any language. They are the only
  sources whose writes can run: each one the operator lists in `actions.allowWrite`, once the person agrees to the
  source's own description of it (spec, §4.8).
- **MCP sources** are MCP servers whose tools and resources become contexts.

- **Translated sources** are configuration only: polled JSON, a websocket or a JSON-lines file, read by JMESPath
  bindings and matched by registered resolvers.
- **Composite contexts** merge contexts of any sources into one shared world, with per-viewer overlays, per-source
  health and attributed details (`examples/composite/`).

List them in `src/server/sources.json` (template: `src/server/sources.example.json`). Working examples are in
`examples/remote-source/`, `examples/mcp-source/` and `examples/translated/`. To run the earthquake world from
configuration beside the built-in one, start the server with
`EVENTSGRAPH_SOURCES_FILE=examples/translated/quakes.sources.json`, and append lines to
`examples/translated/felt-reports.jsonl` to attach felt reports to quakes.

A viewer can also add data to their own view from the HUD's *Add data* panel: a URL their browser fetches or listens
to, a file, or another server context. The browser merges it with the open context by type and key; the server's
entities keep their ids, and only the server's entities can be asked of it (spec, §5.6). A URL must allow
cross-origin reads.

Sources declare views (spaces, foundations, layers) in their manifests. The operator adds assets to the catalogue
and patches, adds or reorders any context's views with `assets` and `views` in `sources.json` (spec, §6.1), and
replaces the featured contexts with `featured` (spec, §7).

Every source's kinds and fields are its implicit ontology. A deployment can name and describe its types once, for
every source, in `src/server/ontology.json` (template: `src/server/ontology.example.json`): labels, layer defaults, looks, value
labels, merge rules and retention per type, which win over each source's own.

To build a source, read [`docs/CONNECTOR_SPEC.md`](docs/CONNECTOR_SPEC.md):
the graph contract (version 9), the source protocols, how data becomes the scene, the viewer protocol, agent control and rooms.

## Code

| Path | Holds |
| :-- | :-- |
| `src/contract/` | The graph contract: Zod schemas for nodes, links, activities, payloads, messages, manifests and params, with the retired encoding profile and actions kept only to read older manifests; the tool contract every agent and assistant tool is described in (`tools.ts`); model calls and the model proxy's events (`assistant.ts`); meaning resolution (`meaning/`), the node's provenance (`provenance.ts`) and the facet catalogue (`facets.ts`). Server and client both import it |
| `src/models/` | Model provider protocols (Ollama's chat API, OpenAI-compatible chat completions) over the contract's request and event shapes. Pure; the browser's assistant and the server's model proxy both import it |
| `src/compose/` | What several sources say about one world, merged by identity under stable ids, and the event-matching rule EMSC's EventID service documents. Pure; server and client may both import it |
| `src/server/sources/` | The oracle registry, the feed boundary every payload passes, and the source adapters (in-process, HTTP + SSE, MCP) |
| `src/server/lessons/` | The lessons repository: Events Graph's own lessons and the operator's file, merged by id and served at `/api/lessons` |
| `src/server/session/` | One session per viewer: feeds, seqs, the graph each feed has sent, domain events |
| `src/server/transport/` | The Socket.IO viewer protocol and the HTTP API |
| `src/server/agent/`, `src/server/room/` | Agent control over MCP, its tools registered from the tool contract; rooms and presence |
| `src/server/assistant/` | The model proxy: carries viewers' model calls to the model the operator configured |
| `src/server/check/` | `check-source`: a remote source checked through the registry, boundary, session graph rules and intent broker |
| `src/client/app/` | The composition root: builds the scene, feed, view models and bridges, and opens feeds |
| `src/client/theme/` | Themes in the W3C Design Tokens format: a value for each colour role the viewer names, identity and ground included, checked against the colour partition; and the synthesised voice set the sound lexicon is played with. Read by encoding, the HUD and the composition root only |
| `src/client/viewmodel/expression/` | The grammar: each meaning's cues by channel, dimension and colour role, as data; the sound lexicon; what a node's facet band holds; the colour roles and identity slots |
| `src/client/encoding/` | Expression for the engine: `meaningEncoding` draws every context from meaning, and `sound.ts` turns a cue's meaning into numbers |
| `src/client/viewmodel/` | Plain TypeScript view models every renderer reads: selection, feed status, the event log, the viewer's own occurrences for changes of health, the view filter, resolved meaning, entity details and the legend; the scene command seam agents and the assistant act through. No React, three.js or A-Frame |
| `src/client/viewmodel/assistant/` | The assistant's conversation: the turn loop, handles, the scene brief, the prompt, tool checks, approvals, budgets, undo and citations, behind ports |
| `src/client/assistant/` | The assistant's model providers in the browser: finding local models, the server's proxy, credentials |
| `src/client/feed/` | The viewer's feed and any extra feeds, and how their messages reach the scene and its observers |
| `src/client/world/` | Browser composition: the server's feed, extra feeds and the browser's own sources, merged in a worker by `src/compose/` |
| `src/client/engine/` | The scene engine: store, worker layout, instanced rendering, activity, and audio: a cue scheduler (priority voices, flood, background) and a Web Audio synthesiser that play cues as plain numbers |
| `src/client/components/hud/` | The desktop HUD: status bar, context panel, details, legend, hover card, event dock, Find. It reads view models only |
| `src/client/lib/headset/` | The headset renderer: details panel, hover tag and the controller that drives them from the selection |
| `src/client/lib/`, `src/client/components/` | Interaction, the legacy observer layer, and the request and room forms |

## Checks

```sh
npm test                                   # unit, integration and architecture tests
npx tsc -p tsconfig.server.json --noEmit   # server, contract and architecture tests
npx tsc -p tsconfig.json --noEmit          # client and its tests
npm run lint
npm run build
npm run check-source -- http://127.0.0.1:8070   # a remote source, checked by the server's own code
```

`check-source` exits 0 when the source conforms, 1 when anything was refused, and 2 when it could not be reached (spec,
§5.1). The port contract is also published as JSON Schema under `public/contract/v9/`, served at `/contract/v9/`;
after changing a published schema, run `npm run build:contract-schemas`, or the tests fail.

CI runs all of these on Linux. `src/__tests__/architecture.test.ts` keeps the structure honest. It fails if:

- the client imports server code, or the contract imports anything but Zod;
- the session imports an adapter, or rooms and sessions import each other;
- a view model imports anything but the contract and the scene port's types, the HUD imports the engine, the legacy
  layer, the feed or a model provider, or the engine imports a view model;
- model providers or `src/models/` import anything but the contract, view models and each other, the model proxy
  imports anything but the contract, the platform and `src/models/`, or the session, sources or world import it;
- browser composition imports anything but the contract, `src/compose/`, view models and itself, or a renderer
  imports it directly;
- an adapter does its own parameter or field checks;
- a file is unreachable or a dependency unused;
- an import's case differs from the file on disk;
- the name of a removed concept comes back;
- the spaces, foundations, derived geometry, engine, view models, theme or encoding name a data domain (quakes,
  routing, primes and the like);
- a view model or the engine reads the theme, the theme imports anything outside itself, or anything but encoding,
  the HUD and the composition root reads it;
- a built-in source names a colour or a sound (their views name ground roles, and the theme must have each), or
  generic client code gains a colour value (that count may only fall).

`src/__tests__/laws.test.ts` checks the pattern's laws: the merge and expression do not depend on arrival order; every
type in a built-in context has its own identity slot, and each named source its own, apart from the types it reports;
the same meaning from two sources is drawn the same; different meanings are drawn apart; the normal draws no cue;
departures from normal have two cues (with the ones still short of that listed); no meaning is read from the spelling
of a kind; the facet catalogue keeps its prerequisites first and its nominal slots unsuperposed; a facet appears if
and only if its ingredients are present, and the band is empty at normal; and every pulse of a lower salience is
smaller and shorter than every pulse of a higher one. `src/client/engine/audio/__tests__/CueScheduler.test.ts` checks
that a major cue always gets a voice and a notable one never takes a major's, merging, floods, thinning, the bed and
ducking. `src/__tests__/scenario.test.ts` holds the acceptance scenario,
clause by clause, all five passing. `src/server/sources/__tests__/legacy.test.ts` checks that the translator for older
manifests knows every channel a profile could set, so none is dropped unreported, and the fixtures in
`src/contract/__tests__/fixtures/` hold one manifest or message for each version the server accepts.

## Known gaps

- One scene per page: `ObserverController` is static, so two scenes side by side need two windows.
- Sound has been checked headless in Chromium with audio allowed to start, not by ear: the voice set, intervals,
  loudness, background, flood and repeat values are provisional until listening tests, and positional cues have not
  been tried in a headset. Selection and isolation do not yet raise or duck cues, an off-screen major cue has no
  direction marker, and the legend does not say which types share a voice.
- Frame rates are recorded for one desktop only (*Results* in `src/client/bench/README.md`): there, the map table,
  the globe, routing and synthetic graphs up to 20,000 nodes held 60 fps, and up to 5,000 nodes held 120 Hz. No
  frame-rate target has been decided, nothing has been measured on a headset, and no node count or activity rate
  has yet been found where 60 fps is lost.
- Hand poses in rooms rely on A-Frame's `tracked-controls` and have not been tried on a headset.
- The headset details panel and hover tag have not been tried on a headset: their sizes assume a three-mesh-ui
  `fontSize` in metres that is not yet measured, and their text is limited to the characters in the bundled MSDF
  font (others show as `?`).
- Feed opens and intent runs are limited per connection, not per client: a client that reconnects starts with fresh
  budgets (spec, §7).
- Writes run from remote sources only; MCP, translated and in-process sources declare none that run.
- A write cannot be agreed to in a headset: its row says *confirm on desktop*. A read the operator treats as a write,
  chosen in a headset, shows its card on the desktop page.
- The operator's status-bar menu runs controls with no parameters or one enumerated parameter; others need the HTTP
  API.
- A viewer's *Quakes nearby* answers last until their feed closes; nothing clears them sooner.
- Reloading the configuration replaces a source whose entry changed in any way, so an MCP source reconnects even
  when only its policy changed. An action asked on a feed still open on a removed source is refused.
- The camera frames a scene once, when its layout first settles; a viewer who moves the camera before then is moved.
- A composite's members can only attach occurrences to their own nodes; a log that names another source's entities
  belongs in a translated source with that source as an input.
- The operator menu names controls without their context, so two composites' controls read alike.
- Data a viewer adds in the browser is not remembered across reloads, is not shared with a room, and its entities
  cannot be asked of the server. Browser composition has been checked headless in Chromium, not in a headset or
  other browsers, and its cost at large entity counts is not measured.
- The headset Layers page and its menu-button binding have not been tried on a headset.
- The number cloud's views and number lines, and the mathematics contexts, have been checked headless in Chromium
  with software rendering only; their frame rates on a desktop with a GPU, at `xl` or any other size, are not
  recorded. The number cloud's declared plots (*Levels over a line*, *Prime count* and *Prime count against its
  estimate*) span 2 to 20,000 for every size, since a view is the same for every param, so the smaller sizes fill
  only the left of each plot; the earned number lines fit what is shown. An earned number line holds every body on
  the line, so bodies close in value overlap; a pull towards the line was tried first, and the repulsion of
  thousands of bodies still spread them into a band hundreds of units tall.
- The mathematics contexts' server path, measured on the recorded M1 Max desktop (Node 24, one run after a warm-up):
  a full snapshot at the largest sizes built in 1 to 14 ms and passed the feed boundary in 23 to 36 ms, the
  session's graph rules took 2 to 8 ms, and Socket.IO over loopback 7 to 12 ms (random graph, 5,000 vertices and up
  to 11,250 edges, about 1 MB; Galton board, 20 rows and 10,000 balls, 10,252 nodes, 1.2 MB). The random graph's
  last batched second at 5,000 vertices updated 3,981 vertices (uniform) or all 5,000 (preferential) in one delta of
  about 0.5 MB: 12 to 15 ms at the boundary, 1 ms of graph rules and 4 to 5 ms over Socket.IO.
- The Galton board draws each ball's fall into its bin as one particle; the hops from peg to peg are not drawn. Its
  expected counts are bodies, pickable and in the legend, because a source cannot yet send ground.
- The headset Layers page's scene actions have not been tried on a headset. The HUD's *Scene* section reads no
  meaning from intent ids, so playback is a row of generic buttons, not a playback bar.
- The built-in lessons have been walked through headless in Chromium, every step applying with no problems; they
  have not been tried with learners, and nothing here yet shows that they teach. A wait names a count of a kind of
  node, so a run whose progress no node count shows cannot be waited for.
- Travel between views has been checked in tests of the layout and the space, and watched headless; its 900 ms and
  the 20,000-node limit are provisional and unmeasured on a device with a GPU.
- Predictions have been checked in tests and headless in Chromium, not with learners; they work in flat views only.
  The graph algorithms run in the viewer over what it shows, with every link weighing 1, and mark at most 500 nodes
  and edges; they do not change the source's graph and cannot be asked of the server or by agents.
- Prime intervals give each viewer at most 2,000 added nodes (provisional); the first open sieves to ten million in
  the server.
- The Galton board's peg-to-peg hops are not drawn, because an activity cannot be delayed within a step and a tick's
  payload budget would drop most of them.
- The mathematics contexts cover discrete structures, processes and probability; calculus appears only as reference
  curves. There is no coordinate for the complex plane and no param slider. A lesson runs for one viewer, and a room
  cannot follow it. A prediction on an ordinal axis is reported in axis units.
- The epicycloid and cusp counts named in the times tables' description, the playback speeds, the 12-payload tick
  budget, the growth race's 0 to 160 power axis, the Ulam spiral's cell size, the random graph's notable join (20
  vertices) and shortcut count (n/4), the Galton board's notable landing (1 in 100), the log line's two decades and
  the once-a-second delta batch are provisional choices, not tested with learners.
- The routing context's terms: RIPEstat asks that research use be notified to the RIPE NCC, and which CAIDA agreement
  covers AS Rank has not been confirmed; both must be settled before a public demonstration. CAIDA's `relationship`
  is read as the far network's role towards the near one, because its counts match CAIDA's own degree figures; the
  API's documentation was not checked for this. RIPEstat's neighbour `position` is not interpreted.
- Route trails travel each link's own direction (provider to customer), not the direction the announcement spread,
  because an activity must name a link as the graph holds it.
- In the polar *Rings* view, a ring is held by a pull rather than pinned, so dense rings settle a little inside or
  outside their radius.
- The supply network demo's frame rates are not measured on any device. Its server path is: on the recorded M1 Max
  desktop, opening the `xl` world (18,121 nodes, 26,278 links, a 6.5 MB snapshot) through the feed boundary took
  674 ms, the session's graph rules 24 ms, and Socket.IO over loopback 69 ms. Its storylines are tuned at `small`
  and `medium`; at `xl` the supplier failure barely reaches stores.
- An implicit ontology gives every type all of its context's node fields, since contract fields are per context,
  not per kind; a quake's panel can list a region's empty fields.
- A node's `provenance` is believed from any source, as its other fields are: a plain remote source could claim
  sources it does not have (spec, §4.1).
- Operator configurations (MCP and translated contexts, composite bindings) still spell intents as `actions`, which
  are translated when the manifest is built; an `encoding` in them is ignored with a log line and is not listed as a
  gap.
- The facet band's marks, its four positions, and the pulse sizes and durations by salience were checked headless in
  Chromium on a desktop, not with people, at a distance, or in a headset; the band's size is provisional.
- The two-second window in which a source's own occurrence replaces a derived change of health, and the quake
  salience thresholds (magnitude 4.5 notable, 6 major), are provisional values, not tested with people.
- Link width has no meaning to carry: no relation type declares a measure, so every link is still one pixel.
- A viewer's selection following a merge is covered by tests of each part (the World's identity events, the
  session's rules, the selection), but has not been watched end to end in a live merge.
- The agencies' terms in the credits (USGS public domain, EMSC CC BY 4.0) have not been checked against the
  agencies' own published terms.
- Grabbing, turning, scaling and teleporting in a headset have not been tried on a headset, nor has how large nodes
  and labels read at tabletop scale.
- The assistant has no headset panel yet. Its only cloud provider is OpenRouter; its sign-in and calls have been
  checked against OpenRouter's documentation and with an invalid key, not with a real account.
- Undoing an assistant's view change restores the selection, layers and view, not the camera; Home cannot be undone.
- The assistant's live evaluation passed 110 of 110 runs (eleven request types, ten each) with `gemma4:26b` on Ollama
  0.40.19, thinking off, over a synthetic scene on one machine; it says nothing about other models or versions. That
  model sometimes ends an answer with a leaked control token, which the panel removes.
- Looking for LM Studio logs a refused connection in the browser console when it is not running.
- The Content Security Policy keeps fetches open to any https origin and to localhost, because viewers add their own
  sources by URL; `EVENTSGRAPH_CSP_CONNECT_SRC` narrows them. It was checked headless in Chromium with the built
  client (three contexts and the assistant), not in a headset or other browsers.

## Licence

Apache License 2.0; see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). Foundation assets in `public/assets/foundation/` keep their own terms and are credited in the context panel's
footer while shown: coastlines, land and country borders from Natural Earth (public domain), and plate boundaries from Peter Bird (2003), PB2002, converted by
Hugo Ahlenius, Nordpil (ODC-By 1.0). The sample floor plan, and the reference curves and landmarks built by
`npm run build:reference`, are Events Graph's own (Apache-2.0), as are the sample data's icons in `public/assets/images/`.
The headset menu's font texture (`public/assets/fonts/Roboto-msdf.*`) comes from three-mesh-ui (MIT; its notice is in `NOTICE`) and
draws Google's Roboto. Routing data is credited to
CAIDA AS Rank and to the RIPE NCC (RIPEstat, RIS Live) while shown. `npm run build:foundation` rebuilds them from their sources.
The supply network demo's places, ports and airports (`src/server/sources/inprocess/supplynetwork/data/places.json`)
are from Natural Earth (public domain), rebuilt by `npm run build:demo-places`; the demo's data is synthetic and
says so in its credits and details.
