# Changelog

All notable changes to this project are documented here. This
project adheres to [Keep a Changelog](https://keepachangelog.com/)
conventions.

## [Unreleased]

### Added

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

### Removed (BREAKING)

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

- `src/server/.env.example` lists only the variables the server and the
  client build read.

### Fixed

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

### Unchanged

- **The Oracle / Collection / Context extension point is
  untouched.** BasicNetwork and DummyData are unaffected,
  and the generic connector spec at
  `docs/instructions/ai/EVENTSGRAPH_API_CONNECTOR_SPEC.md` remains
  authoritative for building a new oracle.
- No npm dependency was orphaned by the removal.
- No client file changed.
- `IGraphNode.color` is retained. It predates the removed connector
  and remains a valid capability for a future oracle: the renderer
  honors an explicit node `color` over `nodeAutoColorBy`.
