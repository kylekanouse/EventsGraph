# Events Graph

[![CI](https://github.com/kylekanouse/EventsGraph/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/kylekanouse/EventsGraph/actions/workflows/ci.yml)
[![Licence: Apache 2.0](https://img.shields.io/badge/licence-Apache_2.0-blue.svg)](LICENSE)

Events Graph is a live 3D interface to complex systems, such as supply chains, networks and services. Move through a
system as it changes, go to what needs attention, see what it affects, and act on it, on a desktop or in a VR headset,
alone or with others in a shared room. VR support is experimental. Activity travels as particles and pulses with positional sound, so you can see
and hear where things are happening. Anything that can describe itself as nodes, links and events can feed it: a service
over HTTP, an MCP server, or plain configuration.

**[Try the live demo](https://eventsgraph.balancetheory.com)** in a desktop browser: a small shop breaks, and you find the cause and fix it.

![A tour in five scenes: clicking a failing service in a small network to fly in and read its details, flying through a supply network, zooming in on a port closure in East Asia, turning a globe of live earthquakes, and a times table drawing a cardioid](assets/video/events-graph-tour.gif)

*Clicking a failing service to fly in and read its details, flying through a supply network, a port closure spreading in
East Asia, live earthquakes on a globe, and a times table drawing its cardioid.*

## What it looks like

| ![Map of East Asia with supply routes; Seoul and Shanghai distribution centres are ringed red and Beijing amber](assets/images/supply-network-port-closure.png) | ![Inside a 3D network of coloured nodes with one store ringed in pink and its details in a side panel](assets/images/supply-network-one-store.png) |
| :-- | :-- |
| **See trouble spread.** Within a minute of a port closing, two distribution centres are critical and a third is at warning. | **Go in and stop at any node.** One store among 10,011 sites, with its stock, revenue and suppliers beside it. |
| ![Globe centred on the west Pacific with earthquakes as blue spheres and plate boundaries as dashed lines](assets/images/earthquakes-globe.png) | ![Inside a dense cloud of blue nodes and fine links, with bright clusters receding into the distance](assets/images/number-cloud.png) |
| **Watch live data in place.** Earthquakes from two agencies, matched and drawn at their depth against the plate boundaries. | **Fly through a large graph.** The integers up to 20,000, each linked to what it gives when divided by its prime factors: 47,864 links. |

The supply network is generated and its companies are invented. Earthquake data: USGS (public domain) and EMSC-CSEM
(CC BY 4.0). Map credits are under [Licence](#licence).

## The idea

People make sense of a busy world through where things are. Sight and sound arrive from all around, and place tells us
what belongs together and what just changed. Events Graph maps data onto the same things (place, motion and sound), so
that live data can be taken in as one scene, in an ordinary browser.

To get there, every source is first brought into one vocabulary: nodes, links and events. A source joins through an
*oracle*, an adapter that translates the source's own terms into that vocabulary. Everything the oracles send passes
one checked boundary, and what several sources say about the same thing can be merged into one world under stable ids.
Adding a source means describing it to an oracle, not changing the viewer: see [Sources](#sources) and the
[connector spec](docs/CONNECTOR_SPEC.md).

## What's in it

- **[A system you can fix](examples/shop-operations/README.md)** from the scene: a service crashes, you find the cause,
  agree to a restart, and watch the rest recover.
- **[An assistant](#the-assistant-and-other-agents)** that explains the scene and proposes changes for you to agree to,
  on a model you bring. Outside agents can look and explain too.
- **Live sources:** earthquakes from two agencies matched into one map or globe and, if you turn it on, the Internet's
  routing around one network.
- **Generated demos** that need no network: a global supply chain with disruptions, a cloud of integers and their prime
  factors, and mathematical structures that build as you watch.
- **[Lessons](#lessons)** that walk through a scene step by step and ask for a prediction before showing the answer.
- **Shared rooms:** several people in one scene.
- **VR (experimental):** the same scene in a headset, not yet tried on one.
- **[Your own system](#connect-your-own-system):** a process speaking HTTP, an MCP server, configuration alone, or
  several merged into one world.

## Run it

Requires Node 22.13 or later in the 22 line, or 24 or later. CI runs Node 24, the version in `.nvmrc`.

To see a system break and fix it yourself, with nothing to set up:

```sh
npm install
npm run demo
```

It prints the address to open and what to do there ([more](examples/shop-operations/README.md)).

![A service called ledger crashes and three services that need it turn amber; the cause is asked for, a card asks whether to restart ledger, and after Agree all eight are healthy](assets/video/shop-fix.gif)

*The demo: a service crashes, the scene shows what suffers, and a restart runs only after someone agrees to it.*

`npm run build:demo` puts that demo and three more in `dist-demo/` as plain files, for a host that runs no code. Everything
runs in the visitor's browser, each with a shop of their own. It leaves out the sources that call other services, the
assistant, rooms, added data, and agent and operator control.

To work on Events Graph, or run it with your own sources:

```sh
cp src/server/.env.example src/server/.env   # adjust as needed
npm run dev                                   # server on :8050, client on :3000 with hot reload
```

Open <http://localhost:3000> and choose *Open* on the *Start here* card: a port closes and a supply network reacts. Or
pick a source, then one of its contexts, from the request menu, where *Featured*, the contexts the server features,
comes first.
`npm start` builds the client and serves everything from the server instead.

`GET /healthz` answers whether the server is up and how many sources it can read, outside the API's rate limit, for
a probe. With `EVENTSGRAPH_OPERATOR_TOKEN` set, the operator menu's *Re-read sources* (or
`POST /api/operator/refresh`) reads every source's manifest again without a restart, and *Reload configuration* (or
`POST /api/operator/reload`) reads `sources.json` and the ontology file again, adding, replacing and removing sources.
Feeds already open keep running as they were until they close.

The server listens on `127.0.0.1` only. To reach it from a headset or another device on the LAN, set
`EVENTSGRAPH_HOST=0.0.0.0` (or the machine's LAN address) in `src/server/.env` and use `npm start`; the server then
warns at startup that it is reachable from the network.

### Controls

The mouse acts either on the panels or on the scene, and a line above the events bar says which. The page opens on the
panels.

| To | Do this |
| :-- | :-- |
| Use the scene | Click it |
| Use the panels again | <kbd>Esc</kbd> |
| Fly | Move the mouse to look; <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> or the arrow keys to move |
| Orbit, where a view locks the camera | Drag; right-drag to pan; wheel to zoom |
| Select something | Click it in the scene, or its name in a panel; double-click or <kbd>Enter</kbd> for its details |
| Find by name | <kbd>/</kbd>, type, then <kbd>Enter</kbd> |
| Hide or show the panels | <kbd>`</kbd> |

### URL options

- `?open=<source>/<context>&p=<JSON>` shows a context in the request menu with its form filled in; you still choose
  *Get Graph* ([connector spec](docs/CONNECTOR_SPEC.md), §4.7; "spec" below is the same document).
- `?view=<id>` picks one of the context's views when it opens.
- `?room=<name>&name=<you>` joins a shared room.
- `?agent` lets an MCP agent drive your scene (spec, §8).
- `?operator` offers the operator's sign-in in the status bar (spec, §5.3, operator controls).
- `?bench=` runs the renderer benchmark, and `?perf=<seconds>` records frame times while a context runs (both in
  `src/client/bench/README.md`).

## The assistant and other agents

A model can look at a scene, explain it and move your view. It cannot change the system behind the scene: it can only
propose a change, on a card that you agree to or decline.

| | Look and explain | Move your view | Ask the source | Propose a change | Agree to it |
| :-- | :-- | :-- | :-- | :-- | :-- |
| You | Yes | Yes | Yes | Yes | **Yes** |
| The in-app assistant | Yes | Yes | After you approve | Yes | No |
| An outside agent, over MCP | Yes | Yes | Reads the operator permits | No | No |

### The in-app assistant

The left rail's assistant explains what the scene shows, including what the live stream brought (the last 500 entries
of the event log), and moves around it: focus, filter, switch views. After asking you, it can run a read or open another
context. It contacts no model until you first open its panel, and it runs on one you bring:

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

View changes can be undone from their chips. A read missing a parameter it needs is turned back before it reaches you. An
answer stops early if the model repeats a call that was turned back, and says what was. Each answer has a trace of its
model and tool calls. `ENABLE_ASSISTANT=false` in `src/server/.env`, read at build time, leaves the assistant out.

A model can be wrong. [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md#assistant) gives the results it was measured at;
`npm run eval:assistant` and `npm run eval:assistant-math` measure it again against a local Ollama. They are not part of
CI, and their options are at the top of each script.

### Outside agents

Events Graph can be an MCP server, so that an agent you already use can drive your scene. Set a port and a token in
`src/server/.env` and restart:

```sh
EVENTSGRAPH_CONTROL_PORT=8051
EVENTSGRAPH_CONTROL_TOKEN=<a long random string>
```

Point the agent's MCP client at `http://127.0.0.1:8051/mcp` (streamable HTTP) with the header
`Authorization: Bearer <the token>`, and open Events Graph with `?agent` in the address. The page says *Agent control
on*; an agent cannot reach a page without it. Then ask the agent, for example, to open a context, say what needs
attention and take you there. Its tools are listed in the spec, §8.

## Sources

Six sources are built in, and a seventh, `routing`, can be turned on:

- `dummydata`: fixed graphs, and equipment on a sample floor plan.
- `basicnetwork`: a mock network that changes while it streams.
- `routing`: the Internet's routing around one network (`EVENTSGRAPH_ROUTING_FOCUS`, an AS number; GÉANT, AS20965,
  by default). It is there only with `EVENTSGRAPH_ROUTING=on`, because it calls CAIDA AS Rank, RIPEstat and RIS Live
  while a viewer has it open: read their terms of use first. Networks sit on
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
  features the times tables.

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
`examples/shop-operations/`, `examples/remote-source/`, `examples/mcp-source/` and `examples/translated/`. To run the earthquake world from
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

### Connect your own system

[`examples/shop-operations/`](examples/shop-operations/README.md#connect-your-own-system) is the place to start: a system
with its own API, and a small program beside it, the oracle, that translates between the two. Copy it, delete the
system, and change what the oracle says your things are called, what their states mean, what may be asked and what may
be done. `npm run check-source` then reports anything Events Graph would refuse.

Events Graph has no login and sends a source no identity, so a write is made with the oracle's own account. Permit
writes only where everyone who can reach the server may make them, and read
[the checklist](examples/shop-operations/README.md#before-it-can-change-something-real) first.

### Lessons

The left rail's *Lessons* panel walks through a narrated sequence of steps over one context, each step
choosing a view, layers, a focus and intents to run, with text that stands without the picture. A step can wait for
the scene to reach a point, and can ask the learner to predict by clicking in a flat view before the answer is
revealed and checked. Four are built in: *The sieve*, *Times tables*, *Why a bell curve* and *How big is 2²⁰?*. The
Overview's *Graph* section runs a breadth-first search, a shortest path or a spanning tree over whatever graph is
shown. An operator adds or replaces lessons in `src/server/lessons.json`
(template: `src/server/lessons.example.json`; spec, §7). Changing the view, from the panel or a lesson, moves bodies
to their new places instead of jumping, and the camera then turns to the selected node.

![A Galton board: balls have fallen through twelve rows of pegs into stacks that follow the expected bell curve](assets/images/galton-board.png)

*The Galton board, the scene behind the bell curve lesson: each stack grows towards its expected count.*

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
| `src/demo/` | The demo that needs no server: the same sessions and sources in a web worker, and what stands in for the page's connection and for Node |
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

`src/__tests__/laws.test.ts` checks rules that hold for any data: the merge and expression do not depend on arrival order; every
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

## Versioning

Versions follow [semantic versioning](https://semver.org/). From 1.0 until 2.0, these keep working, or change only by
adding to them:

- **The contract for sources:** a source written for a contract version the server accepts goes on being accepted (spec,
  §4).
- **Configuration files:** `sources.json`, the ontology file and `lessons.json`, and the settings in
  `src/server/.env.example`.
- **The [URL options](#url-options)** listed above, except `?bench=` and `?perf=`.
- **The HTTP addresses** this README and the spec describe.

Not covered: the code inside `src/`, how the scene looks and sounds, the content of the demos and lessons, the wording
and results of the assistant, and anything marked experimental.

## Status

Events Graph is tested by its automated suite, headless in Chromium, and on one desktop. The shop demo has also been
tried by hand, sound included, in Brave, Safari and Firefox on macOS. The headset paths have not yet been tried on a
headset. [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md) lists what it does not do and what has not been tested.

To report a problem or contribute, see [`CONTRIBUTING.md`](CONTRIBUTING.md); for a security problem,
[`SECURITY.md`](SECURITY.md).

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

The licence covers the code, not the name (section 6). If you publish a modified version, please give it a name of its
own; saying that it is based on Events Graph is fine.
