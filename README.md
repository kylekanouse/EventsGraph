# Events Graph

A 3D and VR interface for graph data that changes while you watch. Sources send a graph, then changes and live
activity; Events Graph lays it out in space, draws activity as particles and pulses with positional sound, and lets
people move through it on a desktop or in a headset, alone or together in a shared room.

## Run it

Requires Node 20 (`.nvmrc`).

```sh
npm install
cp src/server/.env.example src/server/.env   # adjust as needed
npm run dev                                   # server on :8050, client on :3000 with hot reload
```

Open <http://localhost:3000> and pick a context from the request menu. `npm start` builds the client and serves
everything from the server instead.

Useful URL options: `?room=<name>&name=<you>` joins a shared room, `?agent` lets an MCP agent drive your scene (see
the spec, §8), and `?bench=` runs the renderer benchmark (`src/client/bench/README.md`).

## Sources

Two sources are built in: `dummydata` (fixed graphs) and `basicnetwork` (a mock network that changes while it
streams). Others are configured, not compiled:

- **Remote sources** speak HTTP and server-sent events from their own process, in any language.
- **MCP sources** are MCP servers whose tools and resources become contexts.

List them in `src/server/sources.json` (template: `src/server/sources.example.json`). Working examples are in
`examples/remote-source/` and `examples/mcp-source/`.

To build a source, read [`docs/instructions/ai/EVENTSGRAPH_API_CONNECTOR_SPEC.md`](docs/instructions/ai/EVENTSGRAPH_API_CONNECTOR_SPEC.md):
the graph contract, the source protocols, encoding profiles, the viewer protocol, agent control and rooms.

## Code

| Path | Holds |
| :-- | :-- |
| `src/contract/` | The graph contract: Zod schemas for nodes, links, activities, payloads, messages, manifests, params and encoding profiles. Server and client both import it |
| `src/server/sources/` | The oracle registry, the feed boundary every payload passes, and the source adapters (in-process, HTTP + SSE, MCP) |
| `src/server/session/` | One session per viewer: feeds, seqs, the graph each feed has sent, domain events |
| `src/server/transport/` | The Socket.IO viewer protocol and the HTTP API |
| `src/server/agent/`, `src/server/room/` | Agent control over MCP; rooms and presence |
| `src/client/feed/` | The viewer's feed and how its messages reach the scene |
| `src/client/engine/` | The scene engine: store, worker layout, instanced rendering, activity and audio |
| `src/client/lib/`, `src/client/components/` | Interaction, VR controls and panels, and the React HUD |

## Checks

```sh
npm test                                   # unit, integration and architecture tests
npx tsc -p tsconfig.server.json --noEmit   # server, contract and architecture tests
npx tsc -p tsconfig.json --noEmit          # client and its tests
npm run lint
npm run build
```

CI runs all of these on Linux. `src/__tests__/architecture.test.ts` keeps the structure honest. It fails if:

- the client imports server code, or the contract imports anything but Zod;
- the session imports an adapter, or rooms and sessions import each other;
- an adapter does its own parameter or field checks;
- a file is unreachable or a dependency unused;
- an import's case differs from the file on disk;
- the name of a removed concept comes back.

## Licence

MIT
