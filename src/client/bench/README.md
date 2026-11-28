# Benchmark

Loads a seeded synthetic graph into the renderer, runs it through four phases, and reports frame times, draw
calls and heap for each.

## Run

Start the client (`npm run dev`, or `npm run client` for the client alone; the benchmark does not need the
server) and open:

```
http://localhost:3000/?bench=scalefree&nodes=5000&rate=100&seconds=10&delta=100
```

| Parameter | Default | Meaning |
| :-- | :-- | :-- |
| `bench` | `scalefree` | Fixture: `scalefree` (preferential attachment) or `clustered` |
| `nodes` | `1000` | Node count, about 1.5 links per node |
| `seed` | `1` | Seed; the same seed gives the same graph |
| `rate` | `100` | Activities per second in the activity phase; `0` skips the phase |
| `seconds` | `10` | Length of the settled and activity phases |
| `delta` | `100` | Nodes added in the delta phase; `0` skips the phase |
| `renderer` | `legacy` | `legacy` (3d-force-graph-vr) or `engine` (the scene engine); selects the renderer and is recorded in the result |

## Phases

1. **layout**: from loading the graph until the layout reports it has stopped (60 s cap).
2. **settled**: idle, `seconds` long.
3. **activity**: `rate` activities per second on random existing links, `seconds` long.
4. **delta**: adds `delta` nodes, until the layout stops again (60 s cap).

A phase that hits its cap is listed in `timedOut`.

## Result

The result appears in an overlay with a **Download JSON** link, on `window.__EVENTSGRAPH_BENCH__`, and in the
console. Per phase it reports `frames`, `fps`, `p50Ms`, `p95Ms`, `maxMs`, `drawCalls`, `heapMB`,
`layoutMsPerTick` and `activities` (in flight, dropped and rejected so far; the legacy renderer reports only
rejections). `heapMB` is present only in Chromium-based browsers; `layoutMsPerTick` only for the engine, whose
layout runs in a worker and reports its own tick time.

Frames are sampled from A-Frame's tick, which keeps running inside an immersive WebXR session. Software
rendering (headless browsers, SwiftShader) gives frame times that say nothing about real hardware; draw calls
and heap are still comparable there.
