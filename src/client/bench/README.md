# Benchmark

Two measurements share one result format. The **benchmark** (`?bench=`) loads a seeded synthetic graph into the
renderer, runs it through four phases, and reports frame times, draw calls and heap for each. The **session sample**
(`?perf=`) records the same figures while a real context runs, with its views, foundations and live feed.

## Run

Start the client (`npm run dev`, or `npm run client` for the client alone; the benchmark does not need the
server) and open:

```text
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

## Phases

1. **layout**: from loading the graph until the layout reports it has stopped (60 s cap).
2. **settled**: idle, `seconds` long.
3. **activity**: `rate` activities per second on random existing links, `seconds` long.
4. **delta**: adds `delta` nodes, until the layout stops again (60 s cap).

A phase that hits its cap is listed in `timedOut`.

## Result

The result appears in an overlay with a **Download JSON** link, on `window.__EVENTSGRAPH_BENCH__`, and in the
console. Per phase it reports `frames`, `fps`, `p50Ms`, `p95Ms`, `maxMs`, `drawCalls`, `heapMB`,
`layoutMsPerTick` (the layout runs in a worker and reports its own tick time) and `activities` (in flight,
dropped and rejected so far). `heapMB` is present only in Chromium-based browsers.

Frames are sampled from A-Frame's tick, which keeps running inside an immersive WebXR session. Software
rendering (headless browsers, SwiftShader) gives frame times that say nothing about real hardware; draw calls
and heap are still comparable there.

## Session sample

Add `?perf=<seconds>` to an ordinary session and open a context, for example:

```text
http://localhost:3000/?perf=30&view=globe
```

Recording starts at the feed's first snapshot and lasts `seconds` (default 30, at most 600). It records once per
page load. The result has one phase, `session`, with the figures above, plus `context`, `view`, the node and link
counts at the end, and `layoutStopMs`, the time from the snapshot until the layout first stopped, when it did. It
appears in the same overlay, on `window.__EVENTSGRAPH_BENCH__` and in the console. `?bench=` takes precedence when
both are given.

## Repeatable placement

A new node with placed neighbours starts at their centroid plus a jitter drawn from a generator seeded by the
context key (`<oracle>/<context>`) and the node's id; one with none starts on a spiral in arrival order. Loading the
same feed twice therefore starts the layout from the same positions, and the force simulation uses d3-force-3d's
fixed-seed generator. Messages that reach the layout at different ticks still diverge, so runs repeat their start,
not every frame. A view whose space pins positions to properties (`constraint: 'pin'`) gives identical positions.

## Results

The target is not decided yet. The desktop rows below are read against 60 fps (p95 frame time at most 16.7 ms), the
proposed desktop target, and against the display's own 120 Hz (8.3 ms). Each row names its hardware and browser; a
figure says nothing about other machines.

Frame times come from A-Frame's clock, which reads `performance.now()` inside the frame callback rather than the
display's vsync time, so they carry scheduling jitter: at 120 Hz an idle 1,000-node graph shows a p95 of 9.5 ms
while holding 120 fps. A p95 a little over the 120 Hz budget is jitter; a dropped frame shows as about 16.7 ms.

**Desktop, 2026-12-01.** MacBook Pro (Apple M1 Max, 64 GB), macOS 15.3.2, built-in Liquid Retina XDR display at
120 Hz; Chrome for Testing 153.0.8010.12 driven headed by Playwright, WebGL through ANGLE on Metal; a 1600 × 1000
CSS-pixel window at device pixel ratio 2; client built with `ENABLE_STATS=false`. Session samples ran 30 s from the
first snapshot on the live feeds. Benchmark rows give the phase with the highest p95, with defaults `rate=100`,
`seconds=10`, `delta=100`.

| Scenario | Context and view | Nodes / links | fps | p50 ms | p95 ms | max ms | Draw calls | Heap MB | Layout settles |
| :-- | :-- | :-- | --: | --: | --: | --: | --: | --: | --: |
| S1 | `quakes/live`, map table | 334 / 445 | 119.9 | 8.3 | 9.1 | 30.3 | 80 | 33 | 4.4 s |
| S2 | `quakes/live`, globe | 334 / 445 | 119.5 | 8.3 | 9.2 | 87.8 | 80 | 25 | 4.3 s |
| S3 | `routing/routing-live`, tiers, live trails | 137 / 134 | 119.9 | 8.3 | 9.2 | 22.7 | 110 | 35 | 5.7 s |
| S4 | `scalefree`, 1,000 nodes (delta phase) | 1,000 / 1,458 | 120.0 | 8.3 | 9.6 | 12.2 | 22 | 35 | 5.6 s |
| S4 | `scalefree`, 5,000 nodes (activity phase) | 5,000 / 7,377 | 120.0 | 8.3 | 9.8 | 17.9 | 20 | 51 | 6.5 s |
| S4 | `scalefree`, 20,000 nodes (settled phase) | 20,000 / 29,977 | 119.5 | 8.3 | 14.2 | 35.0 | 22 | 90 | 30.1 s |
| S5 | `numbercloud/integers`, xl, cloud, walks | 19,999 / 47,864 | 114.1 | 8.3 | 9.2 | 609.0 | 5 | 155 | over 30 s |
| S5 | `numbercloud/integers`, xl, levels, walks | 19,999 / 47,864 | 114.1 | 8.3 | 9.2 | 632.6 | 22 | 163 | 23.8 s |
| S5 | `numbercloud/integers`, xl, spiral, walks | 19,999 / 47,864 | 111.8 | 8.3 | 9.3 | 659.9 | 69 | 157 | 0.4 s |

Against 60 fps every scenario held, up to the largest graph tried (20,000 nodes); no limit was reached. Against
120 Hz, up to 5,000 nodes the p95 stays within jitter of the budget. At 20,000 nodes p95 rises to 10.8 to 14.2 ms in
every phase, and the activity phase averages 116 fps, so that graph drops frames at 120 Hz. The layout worker
spends about 6, 15 and 91 ms per tick at 1,000, 5,000 and 20,000 nodes, off the main thread. The largest single frames,
50 to 88 ms, came in benchmark phases where the layout runs and in session samples, which start while the first
layout runs; a sample does not record when in its 30 s a spike fell.

The number cloud at 20,000 (S5) held 60 fps in all three views with 47,864 links, about 1.6 times the largest
benchmark's. Its free *Cloud* layout had not stopped by the end of the 30 s sample. *Spiral* pins every node, so its
layout stopped within half a second of the snapshot; two *Spiral* samples gave a p95 of 9.3 ms (the row) and
13.3 ms. The largest single frames were 610 to 660 ms in every view; as above, a sample does not record when they
fell.

**Server path.** On the same desktop, with Node 24, one run after a warm-up, for the largest sizes:

| Context | Graph | Build | Feed boundary | Session's graph rules | Socket.IO, loopback |
| :-- | :-- | --: | --: | --: | --: |
| `mathematics`, random graph and Galton board | up to 10,252 nodes, about 1 MB | 1 to 14 ms | 23 to 36 ms | 2 to 8 ms | 7 to 12 ms |
| `supplynetwork`, xl | 18,121 nodes, 26,278 links, 6.5 MB | not recorded | 674 ms | 24 ms | 69 ms |

The random graph's largest delta, up to 5,000 updated vertices in about 0.5 MB, took 12 to 15 ms at the boundary, 1 ms
of graph rules and 4 to 5 ms over Socket.IO.

**Headset.** Not recorded. S1, S2 and S4 are to be run on the owner's headset.

Scenarios: **S1** `quakes`, map table, default layers (desktop and headset); **S2** `quakes`, `?view=globe`
(desktop and headset); **S3** `routing`, *Tiers*, live trails (desktop); **S4** `?bench=scalefree` at 1,000, 5,000
and 20,000 nodes (desktop and headset); **S5** `numbercloud`, `size: xl`, story *walks*, in *Cloud*, *Levels* and
*Spiral* (desktop).
