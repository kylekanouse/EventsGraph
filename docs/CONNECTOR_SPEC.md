# Events Graph: Connector and Protocol Specification

How to feed Events Graph a graph and a live stream of activity, and how it turns them into a 3D/VR scene. Written for
anyone building a source (a separate process, an MCP server, or code inside Events Graph) and for anyone running
Events Graph with sources configured.

The Zod schemas in `src/contract/` are the source of truth. This document describes them; where the two differ, the
schemas win.

## Contents

1. [What Events Graph renders](#1-what-events-graph-renders)
2. [Vocabulary](#2-vocabulary)
3. [Architecture](#3-architecture)
4. [The graph contract](#4-the-graph-contract)
5. [Providing data](#5-providing-data)
6. [How data becomes the scene](#6-how-data-becomes-the-scene)
7. [Viewer protocol](#7-viewer-protocol)
8. [Agent control over MCP](#8-agent-control-over-mcp)
9. [Rooms and presence](#9-rooms-and-presence)
10. [Examples](#10-examples)
11. [Checklist for a new source](#11-checklist-for-a-new-source)

## 1. What Events Graph renders

- **Nodes** are drawn as discs or icons in 3D, positioned by a force layout. Size, colour, rings and marks come from
  what the data means (§4.6, §6.2), the same way for every source.
- **Links** connect nodes and pull them together in the layout.
- **Activities** are things that happen: a particle travelling along a link, or a pulse on a node, with positional
  sound.
- A graph changes while it is shown: a source sends a **snapshot**, then **deltas** that add, update and remove
  nodes and links, and **activities** as they happen.

Viewers move through the scene on a desktop or in a headset, hover and select nodes, open a node's panel, step
through nodes by kind, and filter by kind.

## 2. Vocabulary

| Term | Meaning |
| :-- | :-- |
| **Oracle** | A data source, identified by an oracle id. It is in-process (built into Events Graph), remote (HTTP + SSE) or MCP |
| **Context** | A named view an oracle offers, with a parameter schema, whether it streams, and what its fields and kinds mean |
| **Manifest** | An oracle's description of itself: id, label, contexts |
| **Feed** | One viewer's open subscription to a context. Every request opens a feed; a context that does not stream sends one snapshot and completes |
| **Payload** | What a source sends: `snapshot`, `delta`, `activity`, `progress`, `complete` or `error` |
| **Message** | A payload with the envelope Events Graph assigns: `contractVersion`, `feed`, `seq`. What a viewer receives |
| **Cursor** | A remote source's own position in its stream, sent back as `Last-Event-ID` to resume. Viewers never see it |
| **Encoding profile** | Contract 6 and earlier: a source's own rules for size, colour, layout forces, particles, pulses and sound. Retired in contract 7 (§6.3) |
| **Session** | One viewer connection's state on the server: its feeds and the graph each feed has sent |
| **Room** | A shared space where viewers see each other's presence. Rooms never carry graph data |

## 3. Architecture

```text
 Remote source ──HTTP + SSE──┐
 MCP server ─────────MCP─────┤
 In-process oracle ──────────┤
                             ▼
                   Source integration          src/server/sources/
                   (registry + feed boundary)
                             │ payloads
                             ▼
                   Graph session               src/server/session/
                   (feed ids, seqs, graph state, domain events)
                             │ messages
                             ▼
                   Viewer transport            src/server/transport/   (Socket.IO, /api)
                             │
                             ▼
                   Browser: FeedClient → Composition → SceneFeed → scene engine   src/client/
                            (+ what this browser adds, §5.6)
```

- **Source integration** holds every oracle in an `OracleRegistry`. Opening a feed resolves the context, checks the
  params against the manifest, and passes every payload through one **feed boundary** (§5.5), whatever kind of
  source it is.
- **The session** wraps each accepted payload in its envelope, keeps the graph each feed has sent, and refuses
  payloads that break the graph rules (§4.5). It reports what happens as domain events.
- **The transport** turns those events into the viewer protocol (§7).
- **The browser** applies the current feed's messages to the scene engine, which lays out and draws the graph. When
  the viewer adds data of their own, the browser composes it with the feed first (§5.6).
- **Agent control** (§8) and **rooms** (§9) sit beside the session; rooms never touch graph data.

## 4. The graph contract

Schemas: `src/contract/schemas.ts`, `manifest.ts`, `semantics.ts`, `ontology.ts`, `params.ts`, `encoding.ts`,
`graphRules.ts`, `requests.ts`, `actions.ts`, `provenance.ts`, `facets.ts`, `assistant.ts`. This is contract version 9.

**Versions.** Every object is strict, so any key or message a reader does not know makes the whole thing invalid.
The rules follow from that:

- **New optional manifest keys stay in the version they arrive in.** A source must not send them to a server older
  than they are; the server is upgraded first. A new value of an existing optional key, such as a new `role`, follows
  the same rule.
- **New message types or message fields mean a new version.** Version 4 adds identity events on deltas (§4.4) and
  the `contractVersion` the server announces with its manifests (§7). Version 5 adds `by` on the viewer's run request and the
  model proxy events (§7); manifests do not change. Version 6 adds `kinds` on links (§4.2). Version 7 removes the
  encoding profile: a context's `encoding` is refused from a source declaring 7, and expression comes from meaning
  alone; a node's `color` is drawn only for types the operator marks with `nativeColours`. Version 8 makes provenance
  a node field (§4.1) and makes intents the one declaration of what can be asked (§4.6): a context declares `intents`
  in place of `actions`, the viewer sends `runIntent` in place of `runAction`, and the agent tool `run_intent` takes
  over `run_action`. Version 9 runs writes behind a person's agreement (§4.8): `runIntent` may answer with a
  `confirm` result, the viewer sends `confirmIntent` or `cancelIntent` (§7), and an intent request to a remote source
  may carry `Idempotency-Key` (§5.1); manifests do not change.
- **The server accepts sources declaring `'2'` to `'9'`**, translates older manifests to version 9 at the port
  (`src/server/sources/legacy.ts`), and speaks only version 9 to viewers: every message envelope and every served
  manifest says `'9'`. An older context's `actions` become the intents they are, without loss. A size rule that sizes
  one kind from one field becomes that kind's `magnitude`; every other profile channel is dropped, logged once per
  context and listed for the operator as a gap (§5.3).
- **The viewer refuses a server on another version** before opening anything, and says which version each side
  speaks, rather than failing message by message.
- **Compatibility fixtures** for each version a server accepts live in `src/contract/__tests__/fixtures/`, and every
  phase that touches the contract adds to them.
Open-ended data belongs in `attrs`.

### 4.1 Node

| Field | Type | Notes |
| :-- | :-- | :-- |
| `id` | string, 1–256 characters | Required. Unique within the graph |
| `label` | string | Shown as the node's text and panel title |
| `kind` | string | What the node is (`service`, `user`, …). Encoding rules, type navigation and the viewer's layers key on it |
| `group` | string or number | Colour group in the default encoding |
| `val` | finite number | Size in the default encoding |
| `color` | string (CSS colour) | Overrides the group colour |
| `icon` | string | Image path; the node is drawn as the icon |
| `desc` | string | Shown in the node's panel |
| `url` | string | Shown in the node's panel |
| `attrs` | object of string, number or boolean values, at most 32 keys | Extra fields. Only keys allowed for the source reach a browser (§5.5). The provenance names below are reserved |

Text fields are at most 2,000 characters.

**Provenance** (version 8) says who reports a node:

```ts
type NodeProvenance = {
  sources: string[]       // every source that reports the node, in the order their values win; at most 64
  partial?: boolean       // fewer sources report the node than report its type
  disputed?: string[]     // properties its sources disagree on beyond the type's tolerance
  stub?: boolean          // named by a relation but reported by no source
}
```

It is curation's: a World's projection writes it on every node it sends (§5.4), and browser composition writes the
same shape with each source the browser reads as one more source (§5.6). A node without it is reported by the feed's
own source alone. A plain source has no reason to send it; one that does is believed, as for any other field.

### 4.2 Link

| Field | Type | Notes |
| :-- | :-- | :-- |
| `source`, `target` | node ids | Required. A link is identified by this ordered pair; there is at most one link per pair |
| `label` | string | |
| `kind` | string | Encoding rules key on it. With `kinds`, the first of them |
| `kinds` | 2–32 distinct strings, starting with `kind` | Every relation type joining the pair. A World sends one link per pair with its relation types in name order; the viewer draws the first four side by side, each in the look encoding rules give its kind, hides each with its kind's layer, counts the link under each, and names every relation in the panel. The link's rest length is the shortest its kinds give |
| `val` | finite number | Colour in the default encoding |
| `attrs` | as for nodes | |

### 4.3 Activity

| Field | Type | Notes |
| :-- | :-- | :-- |
| `id` | string | Required. Assigned by the source |
| `at` | ISO 8601 date-time with offset | Required. When it happened |
| `kind` | string | Required. Encoding rules key on it |
| `source` + `target`, or `node` | node ids | Exactly one of the two: an activity happens on a link or on a node |
| `magnitude` | finite number | Available to encoding rules |
| `durationMs` | positive number, at most 60,000 | Overrides how long the particle or pulse lasts |
| `label` | string | |
| `attrs` | as for nodes | |
| `outcome` | `'ok'`, `'warning'` or `'error'` | Overrides the outcome the activity's kind declares (§4.6), for this one activity: a `request` that failed |

### 4.4 Payloads and messages

A source sends **payloads**:

```ts
type Payload =
  | { type: 'snapshot', graph: { nodes: Node[], links: Link[] }, rootNodeId?: string,
      at?: string,                 // source time the graph was true
      activities?: Activity[] }    // recent activities for the viewer's event log, at most 500
  | { type: 'delta',    delta: { upsertNodes?: Node[], removeNodes?: string[],
                                 upsertLinks?: Link[], removeLinks?: { source: string, target: string }[] },
      identity?: IdentityEvent[],  // version 4
      at?: string }                // source time of the change
  | { type: 'activity', activity: Activity }
  | { type: 'progress', progress: number }          // 0 to 1
  | { type: 'complete' }
  | { type: 'error',    code: string, message: string }
```

A viewer receives **messages**: the same payload with an envelope that Events Graph assigns per viewer.

```ts
type Message = { contractVersion: '9', feed: string, seq: number } & Payload

type IdentityEvent = { type: 'merged' | 'split', from: string, into: string }   // node ids
```

- **Identity events.** A source that keeps ids stable through matches says so on the delta that applies them.
  `merged`: `from` became an alias of `into`; the delta removes `from`, and `into`, the older id, stays. `split`:
  `into` was cut out of `from`, which lives on; both exist after the delta. The viewer moves its selection and
  isolation from a merged id to its survivor, so a match made late (such as an EventID answer) keeps the quake the
  viewer was reading selected.
- **Source time.** `at` lets the viewer say when something was true at the source ("updated 4 s ago") rather than
  when it arrived ("received").
- **Backlog.** A snapshot's `activities` seed the viewer's event log, so a new viewer does not start with an empty
  one. They are listed, never animated. Each must name a node or link in the same snapshot; one that does not is
  dropped on its own and counted as invalid in the feed's health, and the snapshot still applies.

`seq` starts at 1 for each feed and increases by one per message the viewer receives. A source never chooses a
viewer's feed id or seq. The remote protocol carries whole messages on its own wire (§5.1), but their `feed` and
`seq` are the source's, used only to resume.

**Limits.** At most 50,000 nodes and 100,000 links per payload, ids of at most 256 characters, text of at most 2,000,
at most 32 `attrs` keys. A deployment can tighten these per source (`ContractLimits`).

### 4.5 Graph rules

The session keeps the graph each feed has sent and applies the same rules the scene does
(`src/contract/graphRules.ts`). A payload that breaks them is not forwarded and takes no `seq`; the viewer is told
with `feedRejected` (§7).

- **Snapshot**: replaces the graph. Node ids must be unique, link pairs must be unique, and every link must name
  nodes in the same snapshot.
- **Delta**: removals apply first (`removeLinks`, then `removeNodes`, which also removes the node's links), then
  `upsertNodes`, then `upsertLinks`. An upsert replaces the whole node or link. A link may name a node the same delta
  adds, but not an unknown node or one the delta removes, and no node may be both removed and upserted. Removing
  something the graph does not hold is not an error. A rejected delta changes nothing.
- **Identity events**: a merged `from` must be held before the delta and removed by it, and its `into` held after
  it; both ends of a split must be held after it. An event that does not fit rejects the whole delta.
- **Activity**: must name a node, or a link by `source` and `target`, that the graph holds.
- **Size**: a feed's graph holds at most 100,000 nodes and 200,000 links.

### 4.6 Manifest

```ts
type Manifest = {
  contractVersion: '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  oracle: { id: string, label: string, description?: string }
  contexts: Array<{
    id: string
    label: string
    streamable: boolean          // false: one snapshot, then complete
    params: ParamsSchema         // §4.7
    encoding?: EncodingProfile   // versions 2 to 6 only; translated and dropped at the port (§6.3)
    fields?: { node?: FieldRef[], link?: FieldRef[], activity?: FieldRef[] }   // attrs keys the context sends
    kinds?: { node?: NodeKind[], link?: LinkKind[], activity?: ActivityKind[] }
    intents?: Intent[]           // version 8: at most 50, unique ids (below)
    actions?: LegacyAction[]     // versions 2 to 7: translated to intents at the port
  }>
}

type FieldRef = string | FieldDescriptor     // a key alone, or the key described

type FieldDescriptor = {
  key: string
  label?: string                 // "Latency"
  type?: 'string' | 'number' | 'boolean' | 'time'
  unit?: string                  // "ms", at most 20 characters
  format?: 'number' | 'percent' | 'duration' | 'bytes' | 'time'
  role?: 'health' | 'group' | 'position' | 'identifier' | 'magnitude'   // what the field means
        | 'primary' | 'secondary' | 'detail' | 'hidden'                // the older spelling of show
  show?: 'primary' | 'secondary' | 'detail' | 'hidden'                 // how prominent it is in panels
  coordinate?: 'latitude' | 'longitude' | 'height' | 'level' | 'time' | 'value'  // only with role 'position'; degrees for lat/lon
  health?: Record<string, Health>   // value → health; only with role 'health'
  scale?: 'linear' | 'sqrt' | 'log', domain?: [number, number]         // only with role 'magnitude': how values normalise
}

type Health = 'ok' | 'warning' | 'critical' | 'unknown' | 'inactive'
type NodeKind = { kind: string, label?: string, plural?: string, icon?: string, hidden?: boolean,   // icon: a path on Events Graph
                  fields?: string[],    // which of the context's node fields this kind has; all of them by default
                  magnitude?: { from: string, scale?: 'linear' | 'sqrt' | 'log', domain?: [number, number] } }   // the kind's one measure
type LinkKind = { kind: string, label?: string, inverseLabel?: string,                 // "calls" / "called by"
                  closeness?: 'tight' | 'close' | 'normal' | 'loose' }               // how close the relation holds its ends
type ActivityKind = { kind: string, label?: string, outcome?: 'ok' | 'warning' | 'error',
                      retain?: { count?: number, ageSec?: number },   // as an occurrence type's retention
                      ...OccurrenceMeaning }

type OccurrenceMeaning = {
  salience?: Salience | { from: string, steps: Array<[number, Salience]> }   // 1 to 3 steps; each applies from its value up
  direction?: 'onset' | 'recovery'   // starts or ends a condition
  pairs?: string                     // the kind of the opposite direction for the same condition
  magnitude?: { from: string, scale?: 'linear' | 'sqrt' | 'log', domain?: [number, number] }   // the field it measures itself by
}
type Salience = 'routine' | 'notable' | 'major'
```

A context does not name a contract version; the manifest's `contractVersion` covers it.

**What the fields and kinds mean.** Everything here is optional; without it the viewer infers what it can from keys,
and says so.

- **Role and show** answer two questions. `role` says what a field means: `health`, `group` (entities sharing the
  value belong together), `position` (the value places the entity in a space), `identifier`, or `magnitude` (the
  type's one measure, normalised to 0..1 by `scale` and `domain`; without a domain the value is taken as already
  normalised, and a domain given high to low inverts, so its low end draws largest). `show` says how prominent it is: `primary` (shown in the summary), `secondary`, `detail`, or `hidden`
  (left out of the panels). A disclosure value in `role` is read as `show`.
- **Coordinates.** A position field may say which coordinate it is, so a space can use it whatever the field is
  called (§6.1). Latitude and longitude are degrees; a value out of range places nothing. `value` is a place on a
  number line, any finite number, so any quantity a source has can earn a number line.
- **Magnitude from an older profile.** Where a contract 6 or earlier profile sizes one kind from one field, the port
  makes that field the kind's magnitude, with the rule's scale and domain.
- **Health.** At most one field per list has role `health`. A node's health is the value's entry in `health`, the
  value itself if it is already on the scale, or `unknown` if it is missing or unmapped. With no health field the
  viewer claims no health at all. The same function (`healthOf` in `semantics.ts`) runs on the server and the viewer.
- **Kinds** give labels, plurals, relation phrases in both directions, and an activity kind's default outcome. A
  node kind marked `hidden` starts as a hidden layer, with links to its nodes; the viewer can show it from the Layers
  panel or the legend.
- **Occurrence meaning.** Outcome and salience are independent: a hub reopening is `ok` and `notable`, a delivery `ok`
  and `routine`. Undeclared, a `warning` or `error` is `notable` and the rest `routine`. A salience read `from` a field
  takes the activity's attr of that name, else the attr of the node it happens on; a magnitude does the same, else
  the activity's own `magnitude` over 0..1. `pairs` names a kind that exists, and the two have opposite directions.
- **Rules.** A field key appears at most once per list, and a kind at most once per kind list.
- **Changes of health** are the viewer's own occurrences. A delta that worsens a node into `warning` or `critical` is
  an onset with that outcome (`healthWorsened`); a return to `ok` from either is its recovery (`healthRecovered`).
  Changes into or out of `unknown` and `inactive` are none, and snapshots never derive them. Each waits two seconds
  and is dropped if the source sends an occurrence with a direction for the same node within that time, before or
  after. They are `notable`, or as an entity type's `transitions` says.

**Ontology.** The deployment's types, as data (`src/contract/ontology.ts`):

```ts
type Ontology = {
  version: string                       // semantic version, such as 1.0.0
  entities?: Array<{ type: string, label?: string, plural?: string, key: string[], properties?: Property[],
                     layer?: { label?: string, hidden?: boolean },          // how the type's automatic layer starts
                     identity?: number,                                     // the type's identity slot, 1 to 64
                     fill?: string,                                         // a nominal property whose values take the fill
                     transitions?: 'notable' | 'major',                     // how salient its changes of health are
                     voice?: number,                                        // its slot in the voice set; else its identity slot
                     facets?: { withhold?: string[], require?: string[],     // operator only: facets never shown, or required
                                pair?: Partial<Record<Role, string>> },      // the one field that carries a role several share
                     nativeColours?: boolean,                               // operator only: a node's own `color` is drawn
                     layout?: { charge?: number } }>                        // operator only: repulsion over the derived one
  relations?: Array<{ type: string, label?: string, inverseLabel?: string, from?: string, to?: string,
                      display?: 'always' | 'never', identity?: number, closeness?: Closeness,
                      layout?: { distance?: number } }>                      // operator only: rest length over the derived one
  occurrences?: Array<{ type: string, label?: string, outcome?: Outcome, on?: string | { from: string, to: string },
                        properties?: Property[], retain?: { count?: number, ageSec?: number }, ...OccurrenceMeaning }>
  intents?: Intent[]                                                       // as a context declares them (below)
  sources?: Array<{ source: string, label?: string, identity?: number }>   // how a source reads, and its marks' slot
}
type Property = FieldDescriptor & {
  merge?: 'precedence' | 'latest' | 'max' | 'min'   // which source's value is shown; precedence by default
  tolerance?: number                                 // how far numbers may differ before sources disagree
  values?: Record<string, string>                    // what each value means, in the legend and the panels
  slots?: Record<string, number>                     // each value's identity slot, where a type's fill shows the property
}
```

A type is the `kind` of the nodes, links or activities it describes. Roles add `group` (entities sharing the value
belong together) and `position` (the value places the entity in a space) to those of fields. No source has to
declare an ontology:

- **Implicit ontology.** Each context's declarations already are one. Every node kind it names in `kinds` or as an
  intent's `on` is an entity type keyed by the node `id`, with the context's node fields as properties; link kinds are
  relation types, and activity kinds occurrence types with the activity fields. A context that names no kinds has an
  empty one.
- **Operator ontology.** An optional file, `EVENTSGRAPH_ONTOLOGY_FILE` (default `src/server/ontology.json`; template
  `src/server/ontology.example.json`), validated at startup and when the operator reloads the configuration (§5.3, operator controls). A
  missing file means none; an invalid one is logged and ignored at startup, and refuses a reload.
- **System ontology.** What Events Graph declares about the types of the sources it ships
  (`src/server/sources/builtin/ontology.json`), such as each type's identity slot. It patches only types a source
  names and adds none.
- **Effective ontology.** The implicit ontologies of every context, merged by type in the order the manifests are
  listed (the first context to label a type labels it everywhere; properties merge by key), then patched by the
  system ontology, then field by field by the operator's ontology, which can also add types. Its version is the
  operator's, or `0.0.0`. It is served with the manifests (§7).
- **Identity.** A type's identity slot places it in the theme's identity palette: the declared slot, else a stable
  hash of the type's name, never arrival order. The palette has 8 slots; a declared slot above 8 wraps (9 draws as
  1) and is listed on the operator's gaps. The schema accepts 1 to 64, so a palette with more slots needs no change
  to operators' files. A node's own `color` is drawn instead only where its type has
  `nativeColours`, for things known by colour (transit lines, parties).
- **Layout.** The operator's ontology may fix a type's repulsion (`layout: { charge }`, zero or below) or a relation's
  rest length (`layout: { distance }`), which win over the ones drawn size and closeness give. An operator ontology
  written before contract 7 keeps a type's fixed `encoding.charge` or `encoding.distance` as its layout; anything else
  its `encoding` set is dropped and logged.
- **Nominal values.** A value on a closed scale is drawn by that scale's cues, never by a colour of its own. A value
  that says what a thing is makes it a type. Otherwise curation may name one nominal property per type as its `fill`:
  each value then takes the body's fill, by its slot in `slots`, else a hash of the property and value.
- **Groups.** A `group` field says its entities belong together, and is drawn by enclosure where the group gathers
  (a view's `hull` layer). Where a group's members are interleaved, as numbers sharing a smallest prime factor are,
  an outline says nothing, and the value is better a type's `fill`.

**The ontology outranks the source.** The server serves each context with its types applied: kinds take their types'
labels, plurals and starting visibility (`layer.hidden`), relations and occurrences theirs, and the context's encoding
ends with the look the operator's ontology gives each type, so that look wins. The viewer then reads labels,
properties, value labels and the health property from the type first; automatic layers take the type's
`layer.label`, and a relation displayed `never` starts hidden. Two contexts that declare the same type therefore share
one label and layer; they share a look only when the operator's ontology gives the type one, and otherwise each keeps
its own. The legend lists a colour only where it is drawn: a rule whose colour a later rule with the same match always
replaces has no row.

- **Merge rules** drive how the composition World chooses a property's value when sources differ, and when they are
  said to disagree. The built-in earthquake world's merge rules are a `Quake` type of this kind.
- **Retention** bounds a stream's occurrences: a snapshot's backlog is cut to what each type retains before it
  reaches the session, and the viewer's event log keeps no more of a type than its rule allows (`retained` in
  `src/contract/ontology.ts`, so both apply the same rule). A source declares it on an activity kind's `retain`,
  which becomes its implicit occurrence type's; the operator's ontology wins over it. A busy source caps its routine
  kinds this way, so its exceptions stay in the event log.
- **Intents** in the ontology are declarations, served with it. Translated sources and composites declare the intents
  they run and how (§5.4). Every intent a context declares on a type (with `on`) is also an intent of the implicit
  ontology.
- **Sources** are named by curation: a source's `label` is how the legend names it, and its `identity` the slot its
  marks take (§6.2), else a hash of its name. The system ontology names the earthquake agencies.

**Intents** (`IntentSchema` in `src/contract/ontology.ts`) say what a viewer or agent may ask beyond looking: of an
entity, a link or the whole scene. A context declares the intents its source runs; the ontology declares those a
composite runs over several sources. It is the one declaration since version 8; what earlier versions called an action
is translated to one at the port (`intentOf` in `actions.ts`), a `kind` in its match becoming `on`.

```ts
type Intent = {
  intent: string, label: string, description?: string
  target?: 'node' | 'link' | 'scene'                  // node by default
  on?: string                                          // a type: the target's kind
  match?: Record<string, string | number | boolean>   // further values the target must hold: attrs.<key>
  effect: 'navigate' | 'read' | 'write'
  url?: string                   // navigate only: an RFC 6570 level 1 template
  params?: ParamsSchema          // §4.7
  result?: 'details' | 'facts' | 'delta' | 'message'  // what comes back; facts: what was found joins the world
  confirm?: string               // write: what the viewer agrees to
  scope?: 'viewer' | 'shared', decomposition?: 'owner' | 'all' | 'sequence'   // a composite's reads (§5.4)
}
```

- **`navigate`** opens a link in the viewer's browser; nothing runs on the server. `url` must start with a literal
  `http://` or `https://` scheme and host, and may use `{id}`, `{kind}`, `{label}`, `{source}`, `{target}` and
  `{attrs.<key>}`. Values are percent-encoded, so an attribute cannot change the host or the scheme.
- **`read`** runs on the source and answers `details` (a document for the inspector), `delta` (applied to the scene
  like any feed delta, with the next `seq`) or `message` (a line of text).
- **A long read** in a streamable context answers at once with `message`, saying the work has started, and sends what
  it finds later as deltas on its open feeds of that context. The feed stays the one asynchronous channel; there is no
  pending result. The intent request names no session or feed (§5.1), so the source cannot tell which feed asked:
  what it sends later reaches every open feed of the context it sends on, and is shared, not the asker's alone.
- **`describe`** is a reserved id: a read of `details` on a node or link, which the inspector asks for when it opens.
- **`write`** changes data at the source and answers like a read. It needs `confirm`, and runs only once a person has
  agreed to that text (§4.8).
- **Details document:** at most 12 sections, each `{ title, fields: [{ label, value, unit? }] }` (at most 50),
  `{ title, table: { columns, rows } }` (at most 20 columns and 200 rows), or `{ title, links: [{ title, url }] }` (at
  most 20, http(s) only).
- **Who decides.** For a configured source, a read runs only if the operator lists its id in `actions.allow` in
  `sources.json`; one listed in `actions.write` is treated as a write whatever the source declares. A write runs only
  if it is also listed in `actions.allowWrite`, which only a remote source has (§4.8). Built-in oracles' reads run,
  and their writes never do. Every attempt writes one audit line to the server log (`audit: 'action'`: session,
  oracle, context, feed, intent, effect, target, parameter keys but not values, outcome, time).

### 4.7 Parameters

A context's `params` is a small JSON Schema subset. Events Graph generates the request form from it and checks every
request against it before the source is opened; parameters it does not name are dropped and defaults are filled in.

```ts
type ParamsSchema = {
  type: 'object'
  properties: Record<string, {
    type: 'string' | 'number' | 'integer' | 'boolean' | 'array'   // array: of strings
    title?: string, description?: string
    enum?: Array<string | number>                                 // for arrays: items.enum
    default?: unknown, minimum?: number, maximum?: number, maxLength?: number
  }>
  required?: string[]
}
```

An intent's `params` (§4.6) is the same subset; the viewer builds the same form from it for a read (§6.4).

**Links.** `?open=<oracle>/<context>&p=<JSON>` in the page's URL, with the JSON URL-encoded, shows that context in the
request menu with its form filled in from `p`. It never opens the context: the person reads the form and chooses
*Get Graph*, and the server checks the parameters as it checks any request, so a link can ask for nothing a person
could not type. A `p` that is not a JSON object is ignored, and the form starts from its defaults.

### 4.8 Writes

A write runs in two steps, so that what runs is what a person agreed to. The browser is not trusted to say who
clicked; the server can still guarantee the text, the target and the parameters.

1. The viewer sends `runIntent` for a write (§7). The server checks it as it checks a read, then renders the text the
   person will agree to and keeps the prepared run, under a single-use token, for 60 seconds. It answers
   `{ type: 'confirm', token, text, expiresAt }` and runs nothing.
2. The page shows the text as it is. Agreeing sends `confirmIntent { token }`, and the server runs the prepared write
   once: the target and parameters are the ones checked in step 1, since the confirmation carries only the token.
   Declining sends `cancelIntent { token }`; a token that is never sent back expires.

**The text.** It is the intent's `confirm`, with `{label}`, `{kind}`, `{attrs.<key>}` and `{params.<key>}` filled in
from the target and the checked parameters as plain text: control characters become spaces and each value is cut to
100 characters. Other braces stay as written. A read the operator lists in `actions.write` has no `confirm` of its
own, so the text names the intent's label, its target and its parameters, and says it changes data at the source.
`renderConfirm` in `src/contract/actions.ts` renders it.

**What is refused.**

| Refusal | When |
| :-- | :-- |
| `… is a write, and the operator has not allowed it for this source` | The intent is not in `actions.allowWrite` |
| `… is a write, and agents never start a write` | An MCP agent asks (§8) |
| `no write is waiting for that confirmation` | The token is unknown, used already, cancelled, replaced by a later write, or another session's |
| `the confirmation expired; ask again` | More than 60 seconds have passed |
| `that feed is no longer open` | The feed closed after the write was asked for |
| `another write is still running` | The session has a write running; a write's slot is held until the source finishes, even after the deadline answered |
| `… is a write, and a composite runs no writes` | A composite's member would run a write; composites offer no writes |

A session has at most one write waiting; asking for another replaces it. Lessons never run writes. The in-app
assistant can propose one, which the viewer agrees to or declines on the same card (§6.4); it can never be allowed for
the rest of a conversation.

**Who may write.** Only remote sources (§5.1), and only intents the operator lists in `actions.allowWrite`, empty by
default. MCP, translated and in-process sources run no writes.

**Audit.** A write's audit line adds `confirmed: true`, the `idempotencyKey` it was sent with, and `confirmTextHash`,
the SHA-256 of the text agreed to. The text itself and parameter values are never logged.

## 5. Providing data

There are four ways to provide data. All four go through the same feed boundary (§5.5).

| Way | Use it when | Code in Events Graph |
| :-- | :-- | :-- |
| Remote source (HTTP + SSE) | Your data lives in another service, any language, any host | None; a `sources.json` entry |
| MCP source | An MCP server already exposes the data as tools or resources | None; a `sources.json` entry |
| In-process oracle | You are contributing a source to Events Graph itself | A definition under `src/server/sources/inprocess/` |
| Translated source | A public API, websocket or log file speaks its own JSON, and you can say how to read it | None; a `sources.json` entry (§5.4) |
| Composite context | Several sources describe the same things, and viewers should see one world | None; a `composites` entry (§5.4) |

### 5.1 Remote source (HTTP + server-sent events)

**Endpoints the source implements:**

The paths keep `/eventsgraph/v2/` under contract versions 3 and 4: the protocol did not change, only optional keys
were added. A remote source's messages carry its own declared version in their envelope.

| Method and path | Answers |
| :-- | :-- |
| `GET /eventsgraph/v2/manifest` | A manifest (§4.6) |
| `POST /eventsgraph/v2/contexts/{contextId}/query` | A snapshot message for the params in the JSON body. Used for contexts that do not stream |
| `GET /eventsgraph/v2/contexts/{contextId}/feed?params=<url-encoded JSON>` | `text/event-stream`. Each event's `event:` is the message `type`, `id:` its `seq`, `data:` the message JSON. Starts with a snapshot |
| `POST /eventsgraph/v2/contexts/{contextId}/actions/{intentId}` | For a context that declares read or write intents (or, before version 8, actions); the path keeps its name for every version: body `{ target: { node } \| { link: { source, target } } \| { scene: true }, params }`, answer `{ type: 'details', details }`, `{ type: 'delta', delta, at? }` or `{ type: 'message', text }`. Same auth, timeout and size limit as a query |
| `GET /eventsgraph/v2/health` | `{ "ok": true }`. Events Graph does not call it; it is for the operator's monitoring |

**Reads have one deadline.** The server waits at most 30 s for an intent's answer (`ACTION_DEADLINE_MS` in
`src/contract/actions.ts`), then aborts the request, answers the viewer that the source did not answer, and audits the
run as failed with reason `timed out`. A source's `timeoutMs` still governs queries and connections; for an intent it
can only make the wait shorter. The viewer waits 5 s longer than the server, so the server always answers first.
Long work belongs in a query or a feed, or in a long read that answers at once and sends its result on the feed
(§4.6).

**Writes are sent once per agreement.** A write's request carries `Idempotency-Key`, a fresh value for each
agreement. A source should answer a key it has seen with its first answer and do nothing again, so that a request
repeated on the way changes nothing twice. Events Graph does not retry a write itself.

**Who asked.** An intent request carries `EventsGraph-Caller: viewer | agent | assistant`. A source may ignore it, or
use it to answer an assistant more briefly or refuse an agent; the body is unchanged. Events Graph never sends a
session or feed id, which would let a source link one viewer's requests together.

**The published contract.** A running Events Graph serves the port contract as JSON Schema (draft 2020-12) at
`/contract/v9/`: `manifest.schema.json`, `source-message.schema.json`, `intent-request.schema.json`,
`intent-result.schema.json` and `details-document.schema.json`, generated from `src/contract` by `npm run
build:contract-schemas` and kept in step with it by a test. They describe what a source may send. Rules across fields,
such as which contract version may declare intents, and the graph rules (§4.5) are not expressible there.

**`check-source`.** `npm run check-source -- <baseUrl> [--token-env NAME] [--seconds 5] [--json]` checks a remote
source with the server's own code: the manifest through the adapter and the version upgrade, each context opened with
its default parameters through the feed boundary and the graph rules and followed for the given seconds, each read
run through the intent broker on the first entity it applies to, with default parameters, and the gaps the operator
would see. A context whose required parameters have no default, and a read with no entity it applies to, are skipped
and named. It exits 0 when the source conforms, 1 when anything was refused (each with its reason), and 2 when the
manifest could not be fetched.

The source side uses server-sent events rather than WebSockets because the flow is one-way, SSE is plain HTTP with a
server in every language, and `Last-Event-ID` gives resume without extra protocol.

- **Closing a feed is closing the connection.** Stop work when the client disconnects.
- **Resume.** After a dropped connection Events Graph reconnects with `Last-Event-ID` set to the last `seq` it
  received. Continue after it; sending a fresh snapshot first is valid.
- **Order.** `seq` must increase within a feed; a message whose `seq` is not after the last one is dropped.
- **Heartbeat.** Send `: comment` lines when there is nothing to say; a silent feed is reconnected.

**Configuration** (`src/server/sources.json`, or the file named by `EVENTSGRAPH_SOURCES_FILE`;
`src/server/sources.example.json` is a template). Events Graph calls only the base URLs listed here, never one a
browser supplies.

```json
{
  "oracles": [
    {
      "id": "example-remote",
      "adapter": "http-sse",
      "baseUrl": "http://127.0.0.1:8070",
      "authTokenEnv": "EXAMPLE_REMOTE_TOKEN",
      "fieldPolicy": { "node": ["status", "weight"] }
    }
  ]
}
```

| Field | Meaning | Default |
| :-- | :-- | :-- |
| `id` | The oracle id in Events Graph. Replaces the manifest's own id; must not clash with another oracle | — |
| `label` | Replaces the manifest's label | manifest's |
| `authTokenEnv` | Environment variable holding a bearer token. The token never reaches a browser | none |
| `timeoutMs` | Connect and request timeout | 10000 |
| `idleTimeoutMs` | A feed silent this long is reconnected | 45000 |
| `maxMessageBytes` | Largest message, manifest or query answer | 1 MiB |
| `maxMessagesPerSecond` | Payload rate limit (§5.5) | 200 |
| `maxReconnects` | Reconnects before the feed fails with `source-unavailable` | 5 |
| `fieldPolicy` | `attrs` keys allowed through, per node, link and activity | none |
| `actions` | `{ allow: [ids], write: [ids], allowWrite: [ids] }`: reads that may run, intents to treat as writes, and writes that may run once a person agrees (§4.8) | none |

A source that is down when Events Graph starts is retried, at most every 10 seconds, when the oracles are next
listed.

**Reference:** `examples/remote-source/` is a complete source in one file with no dependencies.

### 5.2 MCP source

Events Graph is the MCP client. It starts the server over stdio or connects over streamable HTTP, and offers the
tools and resources named in its configuration as contexts.

| MCP capability | Becomes |
| :-- | :-- |
| A tool whose answer is a snapshot payload or a `{ nodes, links }` graph | A context that does not stream. The answer is read from `structuredContent`, or else the first text content as JSON |
| A tool or resource whose answer is any other JSON | The same, with a `mapping`: JMESPath expressions giving the nodes and the links |
| A resource with `"subscribe": true` | A streaming context: a snapshot from the first read, then each `notifications/resources/updated` re-reads it and sends the difference as a delta |
| A tool's input schema | The context's params (§4.7). Keywords outside the subset are ignored; an optional property the subset cannot express is left off the form, and a tool with such a required property is not offered |

```json
{
  "id": "example-mcp",
  "adapter": "mcp",
  "label": "Example MCP source",
  "transport": { "type": "stdio", "command": "node", "args": ["examples/mcp-source/server.mjs"], "passEnv": [] },
  "contexts": [
    { "id": "topology", "tool": "get_topology" },
    { "id": "hosts", "tool": "list_hosts",
      "mapping": { "nodes": "hosts[].{id: name, label: name, kind: role}", "links": "cables[].{source: from, target: to}" } },
    { "id": "racks", "resource": "inventory://racks", "subscribe": true,
      "mapping": { "nodes": "machines[].{id: name, kind: `machine`}", "links": "machines[].{source: rack, target: name}" } }
  ],
  "fieldPolicy": { "node": ["status"] }
}
```

| Field | Meaning | Default |
| :-- | :-- | :-- |
| `transport` | `{ "type": "stdio", command, args?, cwd?, passEnv? }` or `{ "type": "http", url, authTokenEnv? }`. A stdio server gets a minimal environment plus only the variables in `passEnv` | — |
| `contexts[]` | Each names a `tool` or a `resource`, with optional `label`, `mapping`, `subscribe` (resources only), `fields`, `kinds`, `views`, `actions` and `actionTools`. Its `views` are served as the context's own; the operator's view overlays (§6.1) apply to them as to every source's. Its `actions` are written as before version 8 and served as intents; an `encoding` is ignored | — |
| `timeoutMs` | Connect and request timeout | 10000 |
| `maxMessageBytes` | Largest answer | 1 MiB |
| `minReadIntervalMs` | A subscribed resource is re-read at most this often; updates during a read cause one more read, not one each | 250 |
| `fieldPolicy` | As for remote sources | none |
| `actions` | As for remote sources | none |

A context's `actions` are written as descriptors from before version 8 and served as intents (§4.6). Each one that
runs on the server needs an `actionTools` entry naming
the `tool` to call, optional `arguments` (a JMESPath expression over `{ target, params }`), and an optional `result`
mapping: `details` (JMESPath to a details document) or `nodes` and `links` (JMESPath to nodes and links to add). Without
`result` the tool must answer in the contract.

A mapped field the input lacks is left out rather than sent as null. Each answer must be a valid snapshot (unique
ids, no dangling links) or the feed ends with an `error`. A context whose tool is missing, or whose resource cannot
be subscribed to, is left out of the manifest. There is one connection per MCP source and one subscription per
resource, shared by every viewer. If the server exits, open feeds end with `source-unavailable` and the source is
retried when the oracles are next listed.

A context in the configuration may also carry `fields` and `kinds` (§4.6), which become its manifest's: an MCP
server cannot say what its fields mean, so the operator does.

Contexts come only from configuration; tools and resources are not discovered. A tool is never polled to make a
feed, and resource templates are not supported.

**Reference:** `examples/mcp-source/` offers a tool that answers in the contract, a tool that needs a mapping, and a
subscribable resource.

### 5.3 In-process oracle

A built-in oracle is a plain definition. Its manifest is derived from the definition and checked when the module
loads.

```ts
import { defineOracle } from '../defineOracle'

export const example = defineOracle({
  id: 'example',
  label: 'Example',
  contexts: [{
    id: 'example-live',
    label: 'Live',
    streamable: true,
    params: { type: 'object', properties: { rate: { type: 'integer', minimum: 1, maximum: 20, default: 5 } } },
    fields: { node: ['status'] },        // attrs keys this context sends; others are dropped
    intents: [{                          // optional: each declared intent with the code that answers it
      intent: { intent: 'describe', label: 'Describe', effect: 'read', result: 'details' },
      run: async (target) => ({ type: 'details', details: { sections: [{ title: 'Facts', fields: [{ label: 'Id', value: (target as { id: string }).id }] }] } }),
    }],
    open: (params, sink) => {
      sink({ type: 'snapshot', graph: { nodes: [{ id: 'a', kind: 'service', attrs: { status: 'ok' } }], links: [] } })
      const timer = setInterval(() => sink({ type: 'activity', activity: { id: String(Date.now()), at: new Date().toISOString(), kind: 'ping', node: 'a' } }), 1000)
      return () => clearInterval(timer)
    },
  }],
})
```

Register it in `src/server/sources/inprocess/index.ts`. The examples:

- `dummydata`: fixed graphs, one snapshot per variant, and equipment pinned in metres on a sample floor plan (a
  cartesian view with an `image` foundation and room hulls).
- `basicnetwork`: a mock network that changes while it streams.
- `routing`: the Internet's routing around one focus network, served only when the operator sets `EVENTSGRAPH_ROUTING=on`.
  `EVENTSGRAPH_ROUTING_FOCUS` names the network (an AS number; AS20965, GÉANT, by default). While a viewer watches, it asks CAIDA AS Rank for the focus network's
  relationships and customer cones and RIPEstat for its neighbours every 15 minutes, and subscribes to RIS Live for
  route announcements whose path includes the focus. One world serves every viewer. Networks are placed by tier,
  Events Graph's own bands over customer-cone size (1000 or more, 100, 10, fewer), in a *Tiers* view, and by hops
  from the focus in a polar *Rings* view; announcements are drawn as trails along the links on their path, and each
  network counts the updates of the last 15 minutes. CAIDA's relationships are inferred, not real time; RIPEstat's
  neighbour position is shown in its own terms. Each source has a health node, and a failed source is named.
- `supplynetwork`: a synthetic supply network, generated from `scale`, `scenario` and `seed` params on Natural Earth
  places, with one world per param set for every viewer. A pure domain model (`domain/`: generation, an hourly
  simulation, storylines, impact) sits behind an adapter (`adapter/`) that projects the world to nodes and links,
  sends one delta at most each second, and fills each 100 ms tick up to the feed's budget with exceptions first and
  flow drawn by volume after. Its routine activity kinds declare `retain`, it answers `describe` and `impact`, and its
  operator controls reach every running world.
- `numbercloud`: the integers 2..N linked by division by a prime. The structure is pure (`domain/integers.ts`) and
  memoised per `size`, so a feed opens on a graph already built; one activity stream per `size` and `story` is
  shared by every viewer and fills each 100 ms tick up to a budget of 40 to 100 payloads a second. Each number
  carries its value (coordinate `value`, so it earns both number lines, §6.1), π(n) (the primes up to it), its
  departure from the estimate n / ln n and its cell on the Ulam spiral as position fields. Its *Spiral* view maps
  both `radius` and `angle` with `constraint: 'pin'`, so every node is fully pinned and the layout stops after one
  tick. Its declared plots place the value over 2..20,000 for every size: *Levels over a line* adds Ω(n) on y;
  *Ulam spiral* pins the square spiral's column and row in a flat plane and opens on the primes alone; *Prime count*
  plots π(n) over the estimate drawn as a reference curve; *Prime count against its estimate* plots the departure,
  with the axis at 0 as the estimate. The flat views pin their third axis with a range of zero width. It answers
  `factor` from the node id alone, without an open feed.
- `mathematics` (*Demo: Mathematics*): mathematical structures generated from params, one context per structure,
  each a pure domain model (`domain/`) projected by its own adapter. Every viewer's feed gets its own player, which
  sends a snapshot and plays as it opens; `play`, `pause`, `step`, `back`, `restart` and `speed` (1, 2, 5, 10 or 25
  steps a second) are scene intents that answer a message and move only that viewer's run. *Back* and *Restart*
  replay the run silently from its start and send a snapshot. A player fills each 100 ms tick with at most 12
  payloads: the step's delta, then milestones, then routine activity. *Times tables on a circle* (`n` up to 500,
  `m` from 2 to n − 1) draws the chord from k to m·k mod n one residue a step in a polar *Clock* view; a fixed point
  has no chord, and the last step completes the figure as a notable occurrence. Its `multiplier` scene intent (m
  from 2 to 10) draws the asking viewer's run again from the start with another m, its snapshot replacing the old
  chords. *Growth race* (`upTo` up to 100)
  adds n, n log₂ n, n², 2ⁿ and n! for each n from 2, holding whole values exactly (BigInt) and sending them as text,
  placed by log₁₀ on a linear axis with power ticks; each overtaking is a notable occurrence. *Random graph*
  (`model` uniform, preferential or smallWorld, `n` up to 5,000, `seed`) grows by one random edge a step
  (Erdős–Rényi, n edges), one vertex joining two others in proportion to their degree (Barabási–Albert, from a
  triangle), or one shortcut across a ring of near neighbours (Newman–Watts, n/4 shortcuts), with components kept by
  union–find. Each vertex carries its degree (its magnitude) and its component's size; *By component size* pins
  height to that size on a log axis, so the giant component rises out of the rest. A join of two components of two
  or more vertices is an occurrence, notable when the smaller has 20 or more; the first component to hold more than
  half the vertices is notable. Because a join touches every vertex of the component it grows, its steps are sent
  together at most once a second as one delta. *Galton board* (`rows` 2 to 20, `balls` up to 10,000, `seed`) drops
  one ball a step through the pegs, left or right with chance ½, into its bin, where it stacks. Each bin's expected
  count for the balls dropped so far, dropped × C(rows, bin) / 2^rows, is an `Expected` body of its own type and
  layer at the height its stack should reach, rising only when a ball lands: theory, drawn as data until a source
  can send ground. A landing as unlikely as 1 in 100 is notable. *Sieve of Eratosthenes* (`n` from 10 to 2,000) runs
  the sieve over 2..N one prime or one crossing-out a step, in rows of ten: a number shows as not yet sieved until
  the sieve reaches it, a composite is linked to the prime that crossed it out (its smallest prime factor), and a last
  step names every number left standing a prime. Its numbers have the sieve's own types (`Unsieved`, `SievedPrime`,
  `SievedPrimePower`, `SievedComposite`), so they take no fields from the number cloud's and earn no number line, and
  it answers `factor`. *Prime intervals* counts the primes below ten million in intervals, starting from 2 to 9 and
  each power of ten to the next, each sized by its count on a log scale; its node intents `expand` and `collapse`
  answer deltas to the asking viewer only, cutting an interval into the next power of ten down (or into its numbers
  once it holds ten or fewer) and putting it back, within 2,000 added nodes per viewer. *Stern–Brocot tree* (`depth`
  up to 12) adds a level a step, each fraction the mediant of its neighbours, hanging over a log number line by
  value and level. *Pascal's triangle mod m* (`rows` up to 128, `m` from 2 to 7) adds a row a step, each entry held
  exactly and sent as text, its remainder mod m a nominal value its type's fill shows. *Collatz tree* (`starts` up to
  1,000) follows each start to a value already seen, with *Steps to 1* and *Peak* views; its description says the
  conjecture is unproved and that only the starts it follows are shown to reach 1. No activity carries health; outcomes
  are `ok`.

**Per viewer.** `open` and each intent's `run` receive a third argument, the subscriber (`{ session, feed }`): the
viewer the feed or intent is for. A context that keeps state per viewer, such as a World keeping each viewer's
overlay out of everyone else's scene, keys it on this; an intent runs with the same subscriber as the feed it was
asked from.

**Operator controls.** A context may list `controls`: changes to Events Graph's own shared state for that context,
such as connecting or disconnecting what it reads. They reach every viewer, so they never appear in the manifest and
viewers cannot run them. The operator runs them over HTTP when `EVENTSGRAPH_OPERATOR_TOKEN` is set:

```text
GET  /api/operator/controls                             → { controls: [{ oracle, context, controls: [{ id, label, description?, params? }] }] }
POST /api/operator/controls/<oracle>/<context>/<id>     body { params } → { ok: true, text } | { ok: false, reason }
GET  /api/operator/gaps                                 → { gaps: Gap[] }
POST /api/operator/refresh                              → { ok: true, sources: { ready, total }, gaps: Gap[] }
POST /api/operator/reload                               → { ok: true, changes, sources: { ready, total }, gaps: Gap[] } | { ok: false, reason }
     Authorization: Bearer <EVENTSGRAPH_OPERATOR_TOKEN>
```

`refresh` reads every source's manifest again, so a source's new or changed contexts are served without a restart,
and answers with the gaps afterwards; the operator menu's *Re-read sources* calls it. Feeds already open keep the
declarations they were opened with.

`reload` reads `sources.json` (§5.1) and the operator's ontology file (§4.6) again, and the operator menu's *Reload
configuration* calls it. A source whose configuration is unchanged keeps running as it was, with its connection; one
added starts; one changed in any way, its policy included, is replaced; one removed goes. Views, assets, featured
contexts and the operator's ontology are replaced. Feeds already open on a replaced or removed source run on with
the adapter and policy they opened with until they close, and that adapter is then closed; an action asked on such a
feed runs against the source as configured now, and is refused when the source is gone. `changes` is
`{ added, removed, replaced, kept, ontology }`: source ids, and whether the ontology changed. Either file invalid
refuses the reload with the reason, and the running configuration stays. The in-process sources are not configured,
and a configured source cannot take one of their ids.

**Gaps** are what the served manifests leave viewers to guess, for the operator to close (`Gap` in
`src/contract/gaps.ts`): a field said by key alone, whose meaning and prominence the viewer infers
(`{ kind: 'inferred', of: 'field', oracle, context, entity, property }`), and an activity kind with no `outcome`,
which the viewer takes as ok (`{ kind: 'inferred', of: 'outcome', oracle, context, occurrence }`). They
are read from the manifests as viewers receive them, after the operator's ontology and the field policy. An older
manifest's profile channels, which contract 7 no longer reads, are listed too, with how many rules set each
(`{ kind: 'dropped', of: 'presentation', oracle, context, channel, count, instead }`), where `instead` says what in
the current contract says what that channel said. Across the deployment's ontology
(`curationGaps` in `src/compose/gaps.ts`):

- a facet the operator requires for a type (`facets.require`) that the type's declared fields cannot earn, with the
  contexts whose types declare the missing role (`{ kind: 'missing', of: 'ingredient', type, facet, role,
  couldSupply }`);
- a role the viewer reads from one field (health, magnitude, a position naming a coordinate) that several of a type's
  fields carry, with no `facets.pair` saying which (`{ kind: 'unpaired', of: 'role', type, role, properties }`);
- types one context shows in the same identity colour (`{ kind: 'shared', of: 'identity', oracle, context, slot,
  types, free, proposal }`): `free` lists the slots no type in the context holds and no type elsewhere declares, and
  `proposal` gives each type but one a free slot to declare as its `identity`, keeping a type whose slot is declared.
  The proposal is never applied: a slot follows only from a type's declaration or its name;
- a type declaring an identity slot past the palette's 8 (`{ kind: 'wrapped', of: 'identity', type, declared, drawn
  }`).

Params are checked against the control's schema (§4.7). One control runs at a time across the server, and every
attempt writes one audit line (`audit: 'control'`) with the oracle, context, control, parameter keys and outcome.
Without the token, the routes answer 404 and no control runs.

In the browser, a page opened with `?operator` offers *Operator sign-in* in the status bar. The token is checked
against `GET /api/operator/controls` and kept in that tab's session storage until sign-out; a token the server refuses
is forgotten. The *Operator* menu then lists each control, one entry per value of a control whose only parameter is an
enumeration (*Disconnect an agency: usgs*), and then the gaps. Controls with other parameters are left to the HTTP API.

### 5.4 Translated source (configuration)

A source made of configuration (`adapter: 'translated'`). Each **input** has a transport that delivers the native
system's JSON, and bindings that translate it into entities, relations and occurrences. **Resolvers** say which
inputs' entities are one, and one World merges them into a single context that every viewer shares. Transports run
only while someone watches. A working example, the earthquake world from USGS, EMSC and a felt-reports log, is
`examples/translated/quakes.sources.json`.

```jsonc
{
  "id": "quakes-config", "adapter": "translated", "label": "…",
  "endpoints": { "usgs-day": "https://…/2.5_day.geojson", "emsc-day": "https://…&start={since:86400}", "emsc-eventid": "https://…?source_id={value}…" },
  "inputs": [
    { "id": "usgs", "transport": { "kind": "http-json", "endpoint": "usgs-day", "intervalSec": 60 }, "translate": { "entities": [ … ], "relations": [ … ] } },
    { "id": "felt", "transport": { "kind": "json-lines", "file": "…/felt-reports.jsonl", "from": "end" }, "translate": { "occurrences": [ … ] } }
  ],
  "resolvers": [ { "kind": "mapping", … }, { "kind": "service", … }, { "kind": "association", … } ],
  "types": [ { "type": "Quake", "key": ["id"], "properties": [ { "key": "magnitude", "tolerance": 0.2 } ] } ],
  "announce": [ { "added": "Quake", "occurrence": "QuakeDetected" } ],
  "context": { "id": "live", "label": "…", "fields": …, "kinds": …, "encoding": …, "views": …, "labels": { "Quake": "…" }, "attrs": { "lens": "…" } }
}
```

- **Endpoints** are the only URLs, named by the operator: http or https, with `{since:N}` (the time N seconds ago) and
  `{value}` (what a resolver sends, percent-encoded) as the only placeholders.
- **Transports.** `http-json` polls an endpoint, and each answer replaces that input's last. `ws-json` keeps a websocket
  open, reconnecting with growing pauses, and reads a `snapshot` endpoint first and on every reconnect if one is named.
  `json-lines` reads a file the operator names, one JSON value per line, from its end or start, as it grows. Pushed
  and streamed entities are kept for `keepSec` after they were last reported.
- **Bindings** (`src/contract/translation.ts`). Each reads a list with `from`, then from each item an entity's `type`,
  `key` and `properties`; a relation's `source` and `target`; or an occurrence `on` one entity or between two, with its
  `at`, `magnitude`, `label` and `attrs`. An item without a key is dropped and counted.
- **Expressions** are JMESPath, or a call to a registered helper, `@name(arg, …)`, whose arguments are expressions in
  turn (raw strings `'text'`, bare numbers). The helpers are `epochMs`, `iso`, `string`, `number`, `bool`, `lower`,
  `upper`, `title`, `concat` (undefined when any part is missing, so keys are never half made), `join`, `round`,
  `fixed` and `coalesce`. Configuration can call helpers, never define them; an unknown helper or a broken expression
  fails at load.
- **Resolvers.** `mapping`: a table rewriting one type's keys, such as one centre two inputs name differently.
  `service`: asks an external matching service at an endpoint which entity of `to` is one of `from` (optionally only
  above a property's value); its answer wins, and `none` statuses or an empty answer mean no counterpart; lookups
  that fail are retried after a minute. `association`: pairs what the service was not asked about, by place, time and
  magnitude, by the rule EMSC's EventID service documents (tolerances adjustable). The earlier input's key comes
  first; the World keeps ids stable through matches and splits, and deltas carry the identity events (§4.4).
- **Merge.** Inputs are in precedence order; `types` give properties' merge rules and tolerances (§4.6).
- **Windowing.** An occurrence binding's `window` counts occurrences per entity over `seconds`, lets only `sample`
  through, and sets the count as the property `countAs` on the entity.
- **Projection.** Each entity is a node with its world id and type as `kind`, labelled by `context.labels[type]` and
  with its merged properties plus `context.attrs` as attrs; these expressions also read `type`, `key`, `sources`
  (inputs that contributed), `conflicts` and `stub`. Occurrences on entities the World holds become activities, and
  `announce` adds one when an entity of a type first appears after every input has delivered once.
- **Policy.** Without a `fieldPolicy`, the context's declared fields are the policy, so undeclared attrs never leave
  the server.

**Built-in sources as configuration.** The earthquake world, `quakes`, ships as a translated source
(`src/server/sources/builtin/quakes.json`): USGS and EMSC inputs, EventID and the association rule, health nodes,
regions placed at their quakes, Nearby as an intent, and links out to each agency. An operator source with the id
`quakes` replaces it. Built-in sources' reads run without an allow-list, as in-process oracles' do.

**Intents.** A translated source or composite declares the read intents it runs (`intents`, each as the ontology
declares one: `intent`, `on` a type, `label`, `params`, `scope`, `result`, `decomposition`). Each is one of the
context's intents, on nodes of its type; a `details` intent answers with a details document, any other with a line of
text.

- **Bindings.** In a translated source, an input's `operations` perform an intent: an endpoint whose URL may read
  the target's merged properties (`{=target.lat}`), that input's own (`{=own.id}`) and the intent's params
  (`{=params.radiusKm}`), with bindings for the answer. In a composite, `bindings` name the member intent that
  performs it (under its older key, `action`).
- **Routing.** `decomposition: all` (the default) asks every bound source; `owner` the first bound source that
  contributes the entity. Sources run in parallel, each within 20 s by default. What they find joins the asking
  viewer's overlay, or the shared World for `scope: shared`.
- **Occurrences.** `<Intent>Requested` marks the entity when it starts, then `<Intent>Completed`, `<Intent>Partial`
  (some sources failed) or `<Intent>Failed`, labelled with what each source answered.
- **Partial failure.** The answer names each source's count, or its failure and why; nothing is hidden.
- **Audit.** Every step writes an audit line (`audit: 'intent'`): requested, one per source with its outcome and time,
  and completed with how many entities were added.
- **Details.** A translated source's and a composite's built-in `describe` attributes values to sources; a composite
  also fans out to each member that has its own `describe` and adds its answer under the member's name.
- **Links out per source.** A translated source's `context.actions` takes navigate links, written as before version 8
  and served as intents; projection `attrs` can read
  `bySource.<input>.<property>`, so each link names the right source's id.

**Composite contexts.** `composites` in `sources.json` lists contexts of the composite oracle (id `composite`), each
merging member contexts of any other sources into one World (a composite cannot contain a composite). An example is
`examples/composite/quakes.sources.json`: the two agencies as separate translated sources, merged by a composite.

```jsonc
{ "id": "quakes", "label": "…",
  "sources": [ { "id": "usgs", "label": "USGS", "oracle": "usgs-feed", "context": "recent" }, { "id": "emsc", … } ],
  "endpoints": { … }, "resolvers": [ … ], "types": [ … ], "announce": [ … ], "cap": 10000,
  "fields": …, "kinds": …, "encoding": …, "views": …, "labels": { … }, "attrs": { … } }
```

- **One World per composite context, shared.** Members open, through the registry and their own feed boundary, when
  the first viewer opens the context, and close when the last leaves. Members are in precedence order.
- **Facts from feeds.** A member's nodes are entities of their `kind` (`Node` without one), keyed by their id, or by
  `<key>` when the id is `<kind>:<key>` as a World names its nodes; attrs and the label are properties. Links are
  relations of their kind, activities occurrences. Resolvers apply across members as across a translated source's
  inputs, including `mapping` tables on members' keys.
- **Health.** Each member is a `Source` node (a hidden layer by default) with `status` (`opening`, `live`, `failed`,
  `ended`, `disconnected`), `received`, `lastPayloadAt`, `error`, and `evicted`.
- **Entity cap.** At most `cap` entities are shown, the longest known first; each member's `Source` node says how
  many of its entities are over the cap.
- **Details.** The built-in `describe` intent answers with attribution: the values shown and who reported the entity,
  what each member said, where members disagree, and how the reports were matched.
- **Member intents.** A member's read and navigate intents on nodes appear as `<member>.<intent>`. They run on the
  member that holds the entity, through its broker and policy. What a delta answer adds goes to the asking viewer's
  **overlay** only (the intent is served as a `facts` read and answers with a message), merged over the shared World in a World of that
  viewer's own, and gone when their feed closes; other viewers never see it. Writes never pass through a composite.
- **Operator controls.** *Disconnect a source* closes a member and retracts exactly its facts for every viewer;
  *Reconnect a source* opens it again.

### 5.5 The feed boundary

Every feed, from every kind of source, goes through the same checks (`src/server/sources/boundary.ts`; the payload
and link checks are `src/compose/policy/`, which the browser applies to what it reads itself, §5.6):

1. **Params** are checked against the context's schema before the source is opened. A request that fails is refused
   and the source is never called.
2. **Each payload is validated** against the contract within the source's limits. An invalid payload is dropped. A
   source that sends more than 20 invalid payloads in one feed is given up on: the feed ends with
   `invalid-payloads`. An invalid **snapshot** ends the feed at once with `invalid-snapshot`.
3. **`attrs` are filtered.** Only allowed keys reach a browser: the context's declared `fields` for an in-process
   oracle, the configured `fieldPolicy` for a remote or MCP source. With neither, every `attrs` key is dropped. A
   node's `provenance` (§4.1) is a field, not an attr, so the policy leaves it.
4. **Links.** A node `url` that does not start with `http://` or `https://` is removed; the node is kept and the feed
   goes on. Each removal counts as invalid in the feed's health and is logged once per feed.
5. **Rate.** Payloads over the source's rate are dropped. `complete` and `error` are never dropped, so a feed can
   always end.

The session then applies the graph rules (§4.5) before anything reaches the viewer, and counts what the boundary let
through, dropped or refused as the feed's health (§7).

**Served manifests.** `GET /api/oracles` serves each context with its `fields` narrowed to the field policy, so a
viewer expects only the attrs that can reach it. A policy narrows a declaration and never makes one: a context that
declares no list is served none, and the feed boundary still filters its attrs by the policy. A source with a policy
that allows nothing is served empty lists for the lists it declares.

### 5.6 Browser composition

A viewer can add data to their own view without the server: a URL the browser polls (JSON), listens to (server-sent
events, a websocket) or a file they choose (JSON or JSON lines), and further contexts from the server. The HUD's
*Add data* panel offers all three. What is added is seen by that viewer only and is gone when they reload.

- **Formats.** A *graph* is a contract snapshot's graph or `{ nodes, links }`; each answer replaces the last.
  *Bindings* are a translation (§5.4, the `translate` of an input) as JSON; translated facts gather across answers.
  They may come as `{ translation, ontology }`: the bindings and the types they produce, with what each field means.
  The types apply for that viewer only, beneath the deployment's ontology: they add types and properties and never
  override them. A file whose fields say they are latitude and longitude can then share a map with any other source.
- **Merge.** The current feed, any added contexts and the browser's own sources are merged by the same World the
  server uses (`src/compose/`), by entity type and key, with the server's values first. Resolvers that need a server,
  such as service lookups, do not run in the browser.
- **Ids.** An entity the server sent keeps the server's id and fields, so intents, selection and the server's later
  deltas still apply to it. An entity only the browser has is named `browser:<type>:<key>`. Every node carries its
  `provenance` (§4.1): the sources the server's own provenance names, else `_feed` for the open
  feed's source, which the viewer reads as that oracle; an added context by its label; and each source the browser
  reads by its label. Partial is worked out again over the composed world, so a type the browser adds a source for
  is partial wherever that source is missing.
- **Messages.** Until something is added, the feed's messages reach the scene unchanged. From the first addition, the
  browser sends its own snapshot and deltas, on the current feed's id with seqs that keep rising from the last one the
  scene saw; occurrences from bindings become activities. Removing everything leaves the composed stream running on
  the server's world.
- **Checks.** A graph the browser reads passes the same payload validation as the feed boundary, with the default
  limits and no field policy, and is cut to 5000 entities per source. URLs must be `http(s)` (`ws(s)` for a
  websocket). What the browser can fetch is up to the other site's CORS headers; a refused read is shown as failed.
- **Asking the server.** Only entities with the server's ids can be asked of it: the source's `describe` answer is
  not fetched and read intents are not offered for `browser:` entities, though their links out are.
- **Added contexts** are extra feeds on the same connection (§7), so the limit of 4 open feeds counts them.

Composition runs in a web worker (`src/client/world/`), or on the page where there is none.

## 6. How data becomes the scene

### 6.1 Layout

A force layout (d3-force-3d in a Web Worker) positions nodes in 3D. Links pull their ends together and every node
repels the others, so connected clusters gather on their own. `val` sets a node's drawn size, not its place. A
node's repulsion follows its drawn size, so a larger body keeps more room and a plain one the layout's default; a
link's rest length follows its relation
type's `closeness` (`tight`, `close`, `normal`, `loose`), or the layout's default where none is declared. The
operator's ontology may set either as a number on a type (`layout.charge`, `layout.distance`), which wins. A delta
moves only the nodes near the change; the rest of the layout holds still.

To cluster entities, link them. For a hierarchy, link children to a root.

**Earned spaces.** The viewer offers spaces of its own once the data has earned them, by role and never by field
name: *Map* and *Globe* when at least half of what is shown carries a latitude and a longitude, and *Number line*
when at least half carries a `value`, with *Network* beside them as the way back to the plain layout. *Number line
(log)* comes too when every value shown is positive and they span more than two decades. A number line pins x to the
value and holds y and z on the line, so every body's place is its value alone and bodies close in value overlap; its
axis has generated ticks (decades on the log line), and it starts with every relation of the context hidden, which
the Layers panel can show again. Its domain is what was shown when it was earned, and is then held for the context
with the line itself, so data arriving later never rescales it or takes it away. Their ground is drawn in the
theme's ground colours. Nodes a space cannot place are left to the layout, which draws them towards placed neighbours
along their relations. Earning never changes the view a context opens on.

**Views.** A context can declare views that place nodes by their properties instead of leaving them to the layout
(`views` in the manifest, `src/contract/view.ts`; the first opens by default). A declared view with the id of an
earned space (`network`, `map`, `globe`, `line`, `line-log`) patches it. A view has:

- **a space:** *cartesian*, where each mapped axis is pinned to a property's value or pulled towards it by a
  positioning force, and the other axes stay under the layout; *spherical*, which pins nodes by latitude, longitude
  and a radius (depth) on a globe or on a map table; or *polar*, a horizontal disc where `radius` is a distance from
  the centre (hops from a focus, say), `angle` in degrees and `height` up. A polar node with no angle is held on its
  ring by a strong pull and the layout spreads it around the ring; a radius of 0 is pinned at the centre. Nodes a
  space cannot place are left to the layout or drawn to a shell around it.
- **a foundation:** reference geometry in its space that is not data and is never picked: generated surfaces, grids
  (a graticule on a sphere), shells (rings in a polar space), bands and axes, and lines, areas, labels or images from
  the **asset catalogue**, named by id only. Areas are filled polygons on a sphere, given in longitude and latitude;
  one may cross the antimeridian or circle a pole. A line set with `style.dashed` is drawn dashed, so it differs
  from others by more than colour. An image lies flat across the extent, at the y axis's first `values` entry
  or on the floor. Where a cartesian space leaves x and z to the layout, floors and bands take their width from the
  extent.
- **ground for numbers:** an `axis` in a cartesian space draws its line with a mark and a label at each tick: the
  listed `values`, else ticks generated from the axis's domain by `generate.ticks` (`step`, or powers of ten with
  `decades`, the default on a log axis; `minor` adds four marks between steps, or 2 to 9 times each power; `format`
  is `plain`, `words` for thousand to trillion, or `power`, which on a linear axis reads each tick as an exponent, so
  an axis over log₁₀ of a value is labelled 10⁰, 10²⁰, …). Ticks are capped at 400 per axis, dropping minor marks
  first and then thinning to the next step of 1, 2 or 5. `generate.through: 'origin'` draws an axis or a grid
  through the other axes' value 0 when it is in their domain; by default, `edge`, at their low end (the near end of
  z). A cartesian `grid` lies on the floor (`plane: 'xz'`, the default) or upright (`'xy'`), its lines from the
  origin when it passes through it. In a polar space, `shells` with `generate.axis: 'angle'` draws spokes at the
  listed angles or every `step`, labelled beyond the rim, at most 360; angles are in the angle axis's own units, or
  degrees without one. A polar `grid` draws rings at the radius axis's `values` (quarters of the disc without them)
  crossed by spokes every `step` degrees. `lines` and `labels` from the catalogue draw in cartesian and polar spaces
  too: `generate.on` names the two axes (`x`, `y`, `z`, or `radius` and `angle`) whose values an asset's pairs are,
  so a curve in data units lands right on a linear or log axis. A line breaks where a point falls outside an
  axis's domain or cannot be placed; a cartesian axis the space leaves to the layout takes the value as scene units.
  A label is placed by `at`, a pair read through `generate.on`, beside `lon` and `lat` on a sphere. Built-in
  reference assets, computed by `npm run build:reference`: the curve x / ln x for 2 to 20,000, the line y = x,
  powers of ten from ten to a trillion at their values, and a million, a trillion and a googol at their exponents.
- **layers** (below), a headset scale, a desktop home pose and navigation.

```ts
type ViewSpec = {
  id: string, label: string,
  space: { system: 'cartesian', x?: AxisSpec, y?: AxisSpec, z?: AxisSpec }
       | { system: 'spherical', lat: AxisSpec, lon: AxisSpec, radius?: AxisSpec, projection?: 'globe' | 'table', centreLon?: number }
       | { system: 'polar', radius: AxisSpec, angle?: AxisSpec, height?: AxisSpec },
  scale?: { metres: number, height?: number }, home?: { desktop?: { position, target } | 'fit' },
  unplaced?: 'free' | 'shell', foundation?: FoundationSpec[], layers?: LayerSpec[],
  navigation?: { desktop?: 'orbit' | 'fly', headset?: 'grab' | 'teleport' | 'fly' },
}
type AxisSpec = { property?: string, coordinate?: Coordinate,   // exactly one: a property, or a coordinate read from whichever field each type declares
                  scale?, order?, domain?: [number, number], range?: [number, number], constraint?: 'pin' | 'pull', label?, unit? }
type FoundationSpec = { id, label?, hint?, primitive: 'axis' | 'grid' | 'shells' | 'bands' | 'surface' | 'lines' | 'areas' | 'labels' | 'image',
                        asset?: string, style?: { color?, opacity?, dashed? }, visible?, distance?,
                        generate?: { step?, values?, axis?: 'x' | 'y' | 'z' | 'radius' | 'angle', labels?,
                                     ticks?: { step?, decades?, minor?, format?: 'plain' | 'power' | 'words' },
                                     on?: [axis, axis], through?: 'origin' | 'edge', plane?: 'xz' | 'xy' } }
type LayerSpec = { id, label?, band?: 'data' | 'derived', of?: 'nodes' | 'links', select?: { type?: string | string[], where?: Record<string, scalar> },
                   parent?, hint?, filter?: { property, label, domain, step? }, derive?: 'dropLine' | 'hull', group?: string,
                   style?, visible?, opacity?, attribution?: string[] }
```

Axes, selections and filters name ontology types (a node's `kind`) and properties (its `attrs` keys). A view patches
the viewer's automatic layers by their ids: `type:<type>`, `relation:<type>` and `overlay`.

A `style.color` names a ground role (`ground.line`, `ground.border`, `ground.land`, `ground.grid`, `ground.surface`,
`ground.boundary`, `ground.band`, `ground.drop`), which the viewer's theme gives a value, or is a CSS colour drawn as
given. A role the theme does not have leaves the default colour. The built-in sources name roles only.

**The operator's say.** In `sources.json`:

- `assets`: catalogue entries `{ id, primitive: 'lines' | 'areas' | 'labels' | 'image', file, credit, licence }` that
  extend the built-in ones (Natural Earth coastlines, land and country borders, PB2002 plate boundaries, a sample floor
  plan, Events Graph's reference curves and landmarks) and replace any with the same id. A lines file is
  `{ lines: [[lon, lat, lon, lat, …], …] }`, or pairs of axis values for `generate.on`; an areas file is
  `{ areas: [[outline, ...holes], …] }` with each ring a flat `[lon, lat, …]` list; a labels file is
  `{ labels: [{ text, lon, lat } | { text, at: [a, b] }, …] }`. An image is a png, jpeg, webp or svg file. `file` is a path under
  `assets/` with no dot segments or scheme; every entry has a credit.
- `views`: overlays keyed `*` (every context) or `<oracle>/<context>`, each `{ views?, remove?, default? }`. An
  overlay view patches the view with its id or adds one; `remove` drops views; `default` puts one first.

**Merging,** from lowest precedence to highest: the source's views, the `*` overlay, the context's overlay. Lists
(views, foundation entries, layers) merge by `id`: an entry patches the one with its id field by field, nested objects
key by key, or is added at the end; a space of another system replaces the space; `remove` inside a view drops
inherited foundation entries and layers, and removing then re-adding an id replaces it whole. The rules are a test
table in `src/compose/__tests__/views.test.ts`.

**Checks.** After merging, and after the field policy, a view is served only if it has a label and a space, names
only properties the context declares to viewers (so it cannot depend on a withheld field), only types and relations
the context declares, only assets in the catalogue and of its primitive, and puts sub-layers under layers that exist.
Otherwise it is left out and the server logs why, once. `GET /api/oracles` serves the merged views in each context and
the catalogue beside the manifests.

The viewer switches views in the Layers panel or over the scene; `?view=<id>` picks one when the page opens. A
view's default home pose looks straight at a globe or a tall cartesian space, and from above and in front at a
table, a polar disc or a cartesian space much wider than it is tall. `home.desktop: 'fit'` starts there too, then,
once the layout first settles with something drawn (or 3 seconds after data arrives, if it does not settle), eases
the camera over to frame what is visible, and *Home* returns there. It frames once, and does not follow the layout
afterwards. If the viewer moves the camera before or during the framing, the camera stays where they put it and the
framing only becomes *Home*. A space that places every node inside its extent is framed by its extent at once and
does not wait for the layout: a cartesian space that pins `x`, `y` and `z` to `range`s, a globe or table whose
`radius` is absent or has a `range` within 0 to 1, or a polar disc with an `angle` and a radius `range` (and a
`height` `range`, if it has a height). A context with no view is framed the same way as `fit`.

On a desktop the camera centres on the part of the scene the side panels leave uncovered, so the gaze reticle and a
framed graph sit in the middle of what the viewer can see.

**Layers.** What the viewer sees is a set of layers, all viewer state with no effect on the server or other viewers:

- one per type and relation type, a kind declared `hidden` starting hidden;
- one for the viewer's own overlay (nodes with the `overlay` attr, such as *Quakes nearby* answers);
- those a view declares: sub-layers that narrow a type by property values (*EMSC only*), a minimum on a numeric
  property (*Magnitude at least*), and derived geometry: drop lines from a surface down to each shown node, or a
  hull, an outline around each group of two or more shown nodes that share the `group` property's value, drawn where
  the layout has them and redrawn while it moves;
- one per foundation entry, not clickable.

The viewer shows and hides layers, solos one (only its nodes are drawn), raises a minimum and sets the opacity of
relation, derived and foundation layers. A relation layer's opacity is how its links are drawn: a view dims the other
relations by giving their `relation:<type>` layers an `opacity` below 1, and the one it is about stands out. A link
of several relation types draws each one's strand at its own layer's opacity. The view and layer state are remembered per context in browser storage when it is
available. Every source and asset carries a credit; the panel's footer lists the credits of every data layer with
something shown and every foundation layer drawn.

On a desktop, keys over the scene show a compass where the space has a north, and a key to the radius axis (depth).
In a headset, a controller's menu button (B or Y on Meta Touch, menu on others) opens the panel's Layers page.

### 6.2 Default encoding

Every context is drawn from meaning alone, the same way for every source:

| Channel | Comes from |
| :-- | :-- |
| Node colour | `color` where the type has `nativeColours`, else the type's `fill` property's value where it names one, else the type's identity: its slot (§4.6) in the theme's identity palette |
| Node size | The type's magnitude, from small to large; else `val`; else small and plain; icon nodes have a fixed size |
| Node repulsion and link rest length | From the node's size and the relation type's `closeness` (§6.1) |
| Node ring and label priority | Health, as §6.3 describes; a larger magnitude also keeps its label longer |
| Node icon | `icon` |
| Node band | Marks side by side across the lower core, at most four positions: while fewer sources report a node than report its type, a mark per reporting source in that source's identity colour; where its sources disagree, the theme's warning colour in the last position. Nothing at normal |
| Node core | Unfilled, a rim with an open centre, for a node known only by reference (`provenance.stub`) |
| Link colour | The relation type's identity |
| Activity colour | The node's colour when the outcome is ok; the theme's warning or error colour otherwise |
| Activity size | By salience: `notable` 1.8 times and `major` 2.6 times a `routine` particle or pulse; a magnitude grows it within its tier by up to 40%, so every pulse of a lower tier stays smaller than every pulse of a higher one |
| Activity shape | A small particle along a link; a pulse the size of the node on a node; a diamond for an error |
| Activity duration | By salience: 1.6 s `routine`, 2.5 s `notable`, 4 s `major`; or the activity's `durationMs` |
| Activity sound | A cue from meaning (below), at the activity's node |

Its legend is generated from the same grammar: kinds in their identity colours, the sources marked in some band
(*Reported by*) and the disputed mark, nodes known only by reference, health and outcomes as drawn, the field
each type's size measures, and every cue the context's activity kinds can sound, each with a play button.

**Sound.** A cue is chosen by what an activity means, never by its kind's name:

| Meaning | Sound |
| :-- | :-- |
| Salience | `routine`: no cue of its own, a quiet grain in the background, thinned to a few a second, and above about eight a second a soft bed instead. `notable`: two notes. `major`: three notes, louder, repeating every ten seconds until acknowledged |
| Outcome | The interval: a fifth for `ok`, a fourth for `warning`, a semitone with amplitude roughness for `error` |
| Direction | An onset falls, a recovery rises; without one the two notes sound together |
| Magnitude | Louder within the tier, never as loud as the tier above |
| The node's type | The voice: one of six synthesised timbres, by the type's `voice`, else its identity slot |

A major cue always gets one of the eight voices, taking the lowest, oldest one; a notable cue never takes a major's.
Repeats of one meaning at one node close together merge, and more than five notable cues in two seconds raise the
background instead of sounding. The background ducks while a major cue sounds. All these values are provisional,
until tested with people.

A major occurrence waits for the viewer to acknowledge it: by selecting its node, from the status bar's chip, the
event log's row or the headset's Layers page, or when the kind it `pairs` with arrives at the same node. Only the
newest waiting one repeats. Acknowledgement is per viewer and lasts for the session; rooms do not share it. The viewer
also has its own cues in a reserved voice without position: a context's first snapshot (unless the operator set
`INIT_GRAPH_LOAD_SOUND_URL`, which plays instead), the connection lost and back, a payload or feed refused, and an
action's answer. The sound controls (mute, volume, major cues only, background) are in the status bar and on the
headset's Layers page, remembered in browser storage. Browsers start audio only after a click or key press.

An activity's outcome is its own, else its kind's; a kind that declares none is `ok`, whatever it is called.

### 6.3 Encoding profiles (retired)

Contract 6 and earlier let a context carry an encoding profile: rules mapping fields to size, colour, layout forces,
particles, pulses and sound (`EncodingProfileSchema`, kept in `src/contract/encoding.ts` to read older manifests).
Contract 7 retires it, so one meaning looks and sounds the same from every source: sources say what their data means
(§4.6), and the viewer draws it (§6.2).

A source declaring `'7'` with an `encoding` is refused. An older manifest's profile is translated at the port: a size
rule that sizes one kind from one field becomes that kind's `magnitude`; every other channel is dropped, logged once
per context, and listed on the operator's gaps with what replaces it (`{ kind: 'dropped', of: 'presentation',
oracle, context, channel, count, instead }`). An operator's configuration that still names an `encoding` for a composite, translated or MCP context is
treated the same way.

### 6.4 Interaction

- **Hover** brightens a node or link and, after a short delay, shows a card with its title, kind and up to three
  values.
- **Select** (click, gaze or controller trigger) a node: it is drawn at 1.3× size in its own colour, with its health
  ring, and a halo in the focus colour outside its edge; the focus colour is used for nothing else. The camera
  moves to it, and the right-hand panel shows it: its key fields and what each sets in the encoding, its other
  fields, its connections with direction and kind, and its activity in the last minute. A click on a link selects the
  link. A click on empty space, <kbd>Esc</kbd> in the HUD, or ✕ clears the selection.
- **Details** (double-click, <kbd>Enter</kbd>, or *Details*) widens the panel to the full record: every field and
  connection, recent activity and field changes, the record as received, and the node's `url` if it is http(s).
- **Reads.** The panel lists the reads the context declares on the selected node or link as buttons, and navigate
  intents as links. A read that declares `params` opens a form below the buttons, built from its schema as the
  request menu's is (§4.7); *Ask* checks the values with the same rules the server applies and sends them, and a
  refusal, the viewer's or the server's, stays on the form. A details answer shows below the buttons; any other answer
  becomes a note.
- **Writes.** The panel lists the writes the context declares on the selected node or link beside its reads, marked as
  writes and ending in *...*, whether or not the operator allows them; the server refuses one it does not. Choosing
  one (after its form, if it takes parameters) shows a card with the server's text (§4.8), who asked, and until when
  the agreement holds, with *Decline*, focused first, and *Agree*. Closing the card any other way declines. The answer
  to an agreed write is shown as a read's is; a declined one leaves no note.
- **Next / previous** (‹ › in the panel) step through visible nodes by title.
- **Isolate** keeps the selected entity and its neighbours bright and dims the rest.
- **Filter by kind** (the kind rows of the legend in the panel's Overview) hides nodes of a kind, with their links and
  activities, including nodes that arrive later.
- **Legend.** The Overview's legend is generated from the grammar (§6.2).
- **Events.** The dock along the bottom lists activities and graph changes as they arrive, newest first, with an
  errors-only filter and pause. The text a read answers is listed too, with what it was asked of and, when the
  assistant or a lesson asked, who; it counts against the same 500 entries. A read on a node or link also shows in
  that entity's recent activity.
- **Moving.** A context without a view flies: drag to look, arrow or WASD keys to move. It opens framing what is
  drawn (§6.1). A view can orbit instead:
  drag to turn about a target, right-drag to pan, the wheel to zoom; selecting a node turns the orbit to it. A view
  opens at a home pose that fits its space. The lock beside *Home* switches the current view between orbiting and
  flying from where the camera is, for the rest of the session in that context; the view's `navigation.desktop`
  sets where it starts.
- **A view in a headset** puts its space on a tabletop: 1.5 m across, its surface (or a globe's centre) at standing
  height, in front of the viewer. Holding a grip moves it; holding both turns it and scales it by how far apart the
  hands move. The thumbstick or trackpad teleports to where the controller points on the floor.
- **In a headset**, the controller trigger selects what the laser points at and opens a details panel beside it:
  the same details as the desktop, in *Summary*, *Fields*, *Links*, *Activity* and *Actions* tabs of at most six rows,
  with *Prev*, a page turner, *Close* and *Next*. The panel stands 1 to 3 m away (never under 0.75 m), between 35°
  below and 10° above the horizon, inside the central field of view, and turns only about the vertical axis to face
  the viewer; it moves with the viewer's rig and updates its values in place. Choosing a row in *Links* selects that
  entity; a row in *Actions* runs the action or opens its link, one whose read takes parameters says *open on
  desktop*, and a write says *confirm on desktop*. The trigger on empty space closes it. Hovering a node
  shows a small tag beside it. Find is desktop only.
- **Scene actions.** The Overview's *Scene* section lists every read and write the open context declares on the whole
  scene, in the order it declares them: a button for one with no parameters, a menu for one whose only parameter is an
  enumeration, and a button that opens a form, as the panel's reads do, for one with other parameters. The answer
  shows as a note. Nothing is read from an intent's id, so the mathematics contexts' playback is simply these
  controls. A write asks for agreement on the same card as the panel's. The headset's Layers page lists the same
  actions, one row per value of an enumerated one, *open on desktop* for one that needs a form, and *confirm on
  desktop* for a write.
- **Travel.** When the viewer changes the view, each body the new space places moves from where it is to its new place
  over 900 ms, eased, instead of jumping; once it arrives, the camera turns to the selected node, so the viewer keeps
  hold of it. Data arriving, and a view chosen as a context opens, place bodies at once, so movement comes only from
  the viewer's own action. Above 20,000 nodes bodies jump.
- **Lessons.** The left rail's *Lessons* panel lists the lessons the server offers (§7). Starting one opens its
  context; each step then shows its title and text and applies, in order, its view, its layers, its focus and the
  intents it runs, on the scene or on the focused node. A view, layer, node or intent the scene lacks is listed as a
  problem of that step, and the rest of the step still applies. Details an intent answers show under the step's text.
  The assistant and agents change layers the same way, through `set_layers`. A step that waits holds *Next*, saying
  what it waits for, until the scene holds at least or at most so many nodes of a kind; a wait that runs out is a
  problem of the step. A step that predicts clears the selection and its details, brings the camera home, so the
  whole view is in sight and nothing chosen earlier gives the answer away, and asks the learner to click in a flat
  view (a plane, or a polar disc): the ground pick reads the point back as values of the view's axes, a mark is drawn
  there as reference geometry, the step's intents run, and the answer node's value on the named axis is compared with
  the prediction. Both are stated in the learner's terms: where an axis foundation writes values on that axis, as its
  ticks write them, to the precision the tolerance asks for (10⁸⁰ on an axis of powers of ten); otherwise the
  prediction is named by the node of the answer's own type nearest it on the axis, and the answer by its name (*Bin
  6*). The outcome is the viewer's own `PredictionChecked` occurrence, `ok` within the step's tolerance and `warning`
  outside it, through the same path as the viewer's derived changes of health.
- **Graph algorithms.** The Overview's *Graph* section runs a breadth-first search or the shortest path to the farthest
  node from the selected node, or a spanning tree, over the nodes and links the viewer is shown, whatever the context.
  They run in the viewer, not in a source, because a source's intent sees only its own graph and no source can declare
  an intent for every context. Every link weighs 1, since no relation type declares a weight. What they find arrives
  as the viewer's own occurrences, one wave at a time, and stays marked until *Clear marks*, another algorithm or
  another context: in the focus colour, a line along each edge and a cross through each node, following the nodes as
  they move, and named in the section's note of what was found (at most 500 marks). The source's graph does not
  change.

### 6.5 Budgets

The engine draws every node in one instanced draw and every link in one more. At most 2,048 activities are in
flight at once; when the pool is full the oldest gives way. At most 16 activity sounds play at once, and sounds
starting less than 30 ms apart are skipped. At most 64 labels are shown: the hovered node, selected nodes, emphasised
nodes, then the nodes nearest the camera. An emphasised or nearest node's label gives way to one already chosen that
it would overlap on screen, and the next nearest takes its place; the hovered and selected nodes keep theirs.

## 7. Viewer protocol

Socket.IO on the Events Graph server. Requests are objects, answered through Socket.IO acknowledgements. Schemas:
`src/contract/requests.ts`. The server listens on `127.0.0.1` unless `EVENTSGRAPH_HOST` names another address, and
warns at startup when that address is not loopback.

| Direction | Event | Payload | Answer |
| :-- | :-- | :-- | :-- |
| viewer → server | `openFeed` | `{ oracle, context, params? }` | `{ ok: true, feed }` or `{ ok: false, reason }` |
| viewer → server | `closeFeed` | `{ feed }` | `{ ok: true }` |
| viewer → server | `closeFeeds` | — | `{ ok: true, closed: string[] }` |
| viewer → server | `agentControl` | `{ allow: boolean }` | `{ allow, session }` |
| server → viewer | `feedMessage` | a message (§4.4) | — |
| server → viewer | `feedRejected` | `{ feed, type, reason }` | — |
| server → viewer | `feedEnded` | `{ feed, status: 'completed' \| 'failed' \| 'closed', reason? }` | — |
| viewer → server | `runIntent` | `{ feed, intent, target, params?, by? }` | `{ ok: true, result: { type: 'details', details } \| { type: 'delta', changed } \| { type: 'message', text } \| { type: 'confirm', token, text, expiresAt } }` or `{ ok: false, reason }` |
| viewer → server | `confirmIntent` | `{ token }` | as `runIntent`'s answer to a read |
| viewer → server | `cancelIntent` | `{ token }` | `{ ok: boolean }` |
| server → viewer | `feedHealth` | `{ feed, received, applied, invalid, rateLimited, rejected, lastPayloadAt?, sourceAt? }` | — |
| server → viewer | `agentCommand` | a command (§8) | the page's answer |
| viewer → server | `assistantOffer` | — | `{ offered: false }` or `{ offered: true, model, capabilities? }` |
| viewer → server | `assistantModel` | `{ call, request }`, a model request | `{ ok: true }` or `{ ok: false, reason }` |
| server → viewer | `assistantModelChunk` | `{ call, event }`, a model event | — |
| viewer → server | `assistantCancel` | `{ call }` | `{ ok: true }` |

- **The answer comes first.** The server answers `openFeed` before the feed's first message, so the viewer always
  knows the feed id before its messages arrive.
- **Refusals** (unknown oracle or context, params outside the schema, more than 4 open feeds, too many feeds opened)
  are `{ ok: false, reason }` answers; nothing is opened.
- **Switching feeds.** Send `closeFeed` for the current feed, then `openFeed`, without waiting; drop messages from any
  feed but the current one.
- **Health.** `feedHealth` counts a feed's payloads since it opened: `received` (let through by the boundary),
  `applied` (accepted by the session), `invalid` (outside the contract, or a link removed), `rateLimited` and
  `rejected` (refused by the graph rules). It is sent at most once a second per feed, only after a count changed.
  Shapes: `src/contract/viewer.ts`.
- **Intents.** `runIntent` runs a declared intent (§4.6) on a node or link the feed has sent, or on the scene. A
  target the feed never sent is refused, so a viewer cannot probe ids. A `delta` answer arrives as an ordinary
  `feedMessage` with the next `seq`; the acknowledgement says how many changes it carried. A session may have at
  most 4 runs going and start at most 5 a second. Runs the viewer's in-app assistant asks for carry
  `by: 'assistant'` and have a budget of their own, at most 2 running and 2 a second, so they never use up the
  viewer's; audit lines name `assistant` as the caller.
- **Writes.** `runIntent` for a write answers with `confirm` and runs nothing; `confirmIntent` with that token runs it
  once and answers as a read does, and `cancelIntent` frees it (§4.8). A confirmation that carries anything but the
  token is refused.
- **Model proxy.** When the operator sets `EVENTSGRAPH_ASSISTANT_MODEL_URL` and `EVENTSGRAPH_ASSISTANT_MODEL`, the
  server carries the in-app assistant's model calls to that endpoint (Ollama's chat API, or an OpenAI-compatible one
  with `EVENTSGRAPH_ASSISTANT_API=openai`), with the operator's key if one is set. `assistantModel` is answered at
  once; the model's events follow as `assistantModelChunk`s for that `call`, ending with `done` or `error`. A session
  has one call at a time and at most 30 a minute; a call stops after 3 minutes or 64,000 characters of output, and its
  output tokens are capped at `EVENTSGRAPH_ASSISTANT_MAX_OUTPUT_TOKENS` (4,000 unless set). Requests over 400 kB are
  refused. The server logs each call's id, session, model, token counts and duration, never its text. Without the
  settings, the offer says `offered: false` and model calls are refused. Shapes: `src/contract/assistant.ts`.
- **Isolation.** Each connection is its own session. One viewer's feeds and messages never reach another.
- **Feed opens.** A session may open at most 10 feeds at once and then 1 a second; an open over that budget is
  refused with a reason. Closing is never limited. Budgets are per connection, so a client that reconnects starts
  with fresh ones: put Events Graph behind something that limits connections before exposing it beyond trusted
  viewers.
- **Audit.** Every feed opened, refused or ended writes one audit line (`audit: 'feed'`) to the server log: session,
  feed, oracle, context, parameter keys but not values, the outcome, the reason for a refusal or failure, and how
  long the feed was open.

**HTTP.** `GET /api/oracles` answers `{ contractVersion: '9', oracles: Manifest[], withheld, ontology }`: every oracle
that can be reached, with a valid manifest, its fields narrowed to the field policy (§5.5), and the effective
ontology over them (§4.6). The viewer checks `contractVersion` before anything else and refuses a server that speaks
another version, or does not say.

`GET /api/featured` answers `{ featured: Array<{ oracle, context, label?, params? }> }`, at most 20 entries
(`FeaturedListSchema` in `src/contract/featured.ts`): the contexts the request menu offers first, as the *Featured* source,
each choosing its context and filling in its params as an agent's request does. The list is Events Graph's own
(`src/server/sources/builtin/featured.json`: the supply network's port closure, live earthquakes, the basic network,
then the times tables with m = 2) unless `sources.json` gives `featured`, which replaces it; an empty list features nothing. An entry naming a context that is not served,
or params its schema refuses, is left out, with one log line. The route is viewer protocol, not part of the
contract: a viewer that gets 404 from an older server shows no featured group. Before anything is open, the viewer offers the first entry on a *Start here* card with one
button; nothing opens by itself. The viewer never tells a demo from
its label.

`GET /api/lessons` answers `{ lessons: Lesson[] }` (`LessonsFileSchema` in `src/contract/lesson.ts`): at most 100
lessons, each `{ id, title, summary?, context: { oracle, context, params? }, steps }` with 1 to 50 steps of
`{ title, text, view?, layers?: { show?, hide?, solo? }, focus?, run?: [{ intent, on?: 'scene' | 'focus', params? }],
waitFor?: { kind, atLeast? | atMost?, timeoutMs? }, predict?: { prompt, axis: 'x' | 'y' | 'z' | 'radius' | 'angle',
answer, tolerance } }` (at most 5 runs; a wait lasts 60 s unless it says otherwise, and a prediction's tolerance is in
the axis's own units). Events Graph's own (`src/server/sources/builtin/lessons.json`: *The sieve*, *Times tables*,
*Why a bell curve*, *How big is 2²⁰?*) are merged with the operator's file (`EVENTSGRAPH_LESSONS_FILE`, default `src/server/lessons.json`,
template `src/server/lessons.example.json`) by id, the operator's winning. An invalid file is logged and ignored. A
lesson whose context is not served, whose params its schema refuses, or which runs an intent its context does not
declare is left out, with one log line. Lessons are viewer protocol, not part of the contract: a viewer that gets 404
from an older server offers none. Step text is shown as text, and a step's intents run through the same session
budgets and audit line as any other.

`GET /api/bootstrap` answers what `/api/oracles`, `/api/featured` and `/api/lessons` answer, in one body
(`{ contractVersion, oracles, withheld, ontology, assets, featured, lessons }`). A viewer reads it once as it starts;
later re-reads, such as for a context a source added since, go to `/api/oracles`. Every route under `/api` shares
one rate limit (100 requests per 15 minutes per address).

`GET /healthz`, outside `/api` and its rate limit, answers `{ ok: true, contract: '9', sources: { ready, total } }`
for a probe: how many sources have a manifest the server could read. It names no source, since it needs no token.

## 8. Agent control over MCP

Events Graph can also be an MCP server, so that an agent can drive a viewer's scene. It is off unless
`EVENTSGRAPH_CONTROL_PORT` is set; it then listens on `127.0.0.1` only, at `http://127.0.0.1:<port>/mcp` (streamable
HTTP). With `EVENTSGRAPH_CONTROL_TOKEN` set, every request needs `Authorization: Bearer <token>`. Requests that
carry an `Origin` header, as a browser page's do, are refused. It keeps at most 16 MCP sessions; one idle for 10
minutes is closed, and when all 16 are taken the least recently used one gives way if it has been idle for 30
seconds.

An agent acts only on sessions whose viewer opened Events Graph with `?agent` in the URL; the page then shows "Agent
control on". With one such session, tools act on it; with several, they need its `session` id.

The tools are described once, in `src/contract/tools.ts`, which the in-app assistant also reads. Each tool has a risk
level: `read` (no effect), `view` (changes only the viewer's view), `consequential` (loads data, calls a source, or
adds to the viewer's overlay) or `write` (changes data at a source). Only the in-app assistant has a `write` tool,
`propose_write`, which runs nothing until the viewer agrees on the write's card (§4.8); agents have none, and a write
an agent asks for through `run_intent` is refused. A tool's descriptions name only tools offered to the same audience: an agent is
pointed to `list_oracles`, the assistant to `list_sources`.

| Tool | Does |
| :-- | :-- |
| `list_sessions` | Sessions that allow agent control, with their open feeds (`feed`, `oracle`, `context`, `status`) |
| `list_oracles` | Oracles, their contexts, each context's params and its read intents |
| `open_feed` | `{ oracle, context, params? }`. The viewer's page opens the feed the way the HUD does, so it is checked and encoded the same way, and the HUD shows the context with the agent's params. Answers with the feed id and `receiving`, `completed`, `failed` (with the reason) or `waiting` |
| `close_feed` | Closes the session's feeds; the scene keeps what it shows |
| `focus_node` | `{ node }`, an id or an exact label. Selects the node and moves the camera to it |
| `filter_kinds` | `{ kinds? }`. Shows only nodes of those kinds; no kinds shows all. Opening another context clears it |
| `describe_scene` | `{ kind?, limit? }`. Node and link counts, counts by kind, the selected node, the filter, the open feeds, the view and the views to choose from, health counts, the entities in the worst state, a list of nodes, and the camera: its `position`, the direction it faces, and the `bounds` (`centre`, `radius`) `set_camera` keeps it within |
| `describe_entity` | `{ node? \| link? }`, a node id or exact label, or link ends. What the details panel shows: fields with labels and units, connections, recent activity and the read intents it offers |
| `find` | `{ query, limit? }`. Nodes whose label or id matches, ranked as the HUD's Find box ranks them |
| `recent_events` | `{ node? \| link?, kind?, entry?, errors?, seconds?, limit? }`. What the viewer's live stream brought, newest first, from the last 500 entries the page's event log keeps: events with their kind, nodes or link, magnitude, attributes and error flag, nodes `added`, `removed` or `changed`, and the text reads answered (`read`, `entity` if it was asked of one, `text`, and `by`: `viewer`, `assistant` or `lesson`), with counts by kind. `entry` is `activity`, `added`, `removed`, `changed` or `message`; `limit` is at most 100, 20 if left out. When `kind` is not in the log, the answer lists the kinds that are |
| `choose_view` | `{ view }`. Switches to one of the open context's views |
| `set_layers` | `{ show?, hide?, solo? }`, layer ids `describe_scene` lists. Shows, hides or solos the viewer's layers, as the Layers panel does; solo draws only that layer's nodes. Ids the scene does not have are named in the refusal, and the rest apply |
| `home` | Moves the camera back to the view's home position |
| `set_camera` | `{ position, target }`, each `[x, y, z]` in the scene's coordinates. Points the viewer's desktop camera from `position` at `target`. The target is kept within the bounds, the view's extent or, without a view, what is drawn, and the position within four times their radius of its centre; the answer gives the pose used and whether it was `clamped`. `home` brings the camera back. Refused in a headset, where the viewer's head is the camera, and while nothing is drawn |
| `query_world` | `{ type?, where?, limit?, feed? }`. The entities the viewer's feed holds (the shared world and their overlay), by type and property values |
| `run_intent` | `{ intent, node? \| link?, params?, feed? }`. Runs a read intent the context declares (`list_oracles` lists them) on a node, a link or the scene, under the same policy as a viewer's. A delta answer is applied to the viewer's scene; a composite's intent answers with each source's outcome, and what it finds joins the viewer's overlay. It replaces `run_action` (contract 8) |

## 9. Rooms and presence

Viewers can share a room and see each other as avatars, while each keeps seeing only the graph their own session was
given: a room carries presence, never graph data. Join from the HUD's Room panel, or open Events Graph with
`?room=<name>&name=<display name>`.

- A room name is 1 to 40 lowercase letters, digits or dashes. A room holds at most 8 people and exists while someone
  is in it; a viewer is in one room at a time.
- Each page sends its head pose, and its hands' when controllers are tracked, about ten times a second while it
  moves and every 2 seconds when it does not. The server relays a participant's poses at most about 20 times a second
  and drops the rest, and refuses poses that are not finite or are far outside the scene.
- Poses are in the scene's world coordinates, so the scene's origin is the room's shared origin. Layouts are not
  shared, so the same node can be in different places for different participants.
- Others see a participant id, a display name (control characters removed, at most 40 characters) and a colour, never
  the viewer's connection id.

## 10. Examples

### 10.1 A manifest that says what its data means

```json
{
  "contractVersion": "9",
  "oracle": { "id": "mesh", "label": "Service mesh" },
  "contexts": [{
    "id": "topology",
    "label": "Topology (live)",
    "streamable": true,
    "params": { "type": "object", "properties": { "services": { "type": "integer", "minimum": 3, "maximum": 40, "default": 8 } } },
    "fields": {
      "node": [
        { "key": "status", "label": "Status", "role": "health", "health": { "ok": "ok", "degraded": "warning", "down": "critical" } },
        { "key": "weight", "label": "Weight", "type": "number", "role": "magnitude", "show": "primary", "scale": "sqrt", "domain": [1, 10] }
      ],
      "activity": [{ "key": "latencyMs", "label": "Latency", "type": "number", "unit": "ms" }]
    },
    "kinds": {
      "node": [{ "kind": "service", "label": "Service", "plural": "Services" }],
      "link": [{ "kind": "calls", "label": "calls", "inverseLabel": "called by", "closeness": "close" }],
      "activity": [
        { "kind": "request", "outcome": "ok" },
        { "kind": "outage", "outcome": "error", "salience": "major", "direction": "onset", "pairs": "restored" },
        { "kind": "restored", "outcome": "ok", "salience": "notable", "direction": "recovery", "pairs": "outage" }
      ]
    },
    "intents": [
      { "intent": "describe", "label": "Details", "on": "service", "effect": "read", "result": "details" },
      { "intent": "dashboard", "label": "Open dashboard", "on": "service", "effect": "navigate", "url": "https://dash.example.com/s/{id}" }
    ]
  }]
}
```

Status draws as a ring, weight as size, `calls` holds services close, requests are a quiet background, and an outage
sounds a repeating major cue until acknowledged or restored, and a viewer may open its details or its dashboard.
Nothing here names a colour or a sound.

### 10.2 A snapshot, a delta and an activity (as a source sends them)

```json
{ "type": "snapshot", "graph": {
    "nodes": [
      { "id": "gateway", "label": "Gateway", "kind": "gateway" },
      { "id": "svc-1", "label": "Orders", "kind": "service", "attrs": { "status": "ok", "weight": 4 } },
      { "id": "db", "label": "Database", "kind": "database" }
    ],
    "links": [
      { "source": "gateway", "target": "svc-1", "kind": "calls" },
      { "source": "svc-1", "target": "db", "kind": "reads" }
    ] },
  "at": "2026-11-28T11:59:59Z",
  "activities": [{ "id": "a-0", "at": "2026-11-28T11:59:58Z", "kind": "request", "source": "gateway", "target": "svc-1" }] }

{ "type": "delta", "at": "2026-11-28T12:00:01Z", "delta": {
    "upsertNodes": [{ "id": "svc-2", "label": "Billing", "kind": "service", "attrs": { "status": "degraded", "weight": 2 } }],
    "upsertLinks": [{ "source": "gateway", "target": "svc-2", "kind": "calls" }] } }

{ "type": "activity", "activity": { "id": "a-1", "at": "2026-11-28T12:00:00Z", "kind": "request", "source": "gateway", "target": "svc-1", "magnitude": 0.4, "attrs": { "latencyMs": 312 }, "outcome": "warning" } }
```

A viewer receives each with `"contractVersion": "6"`, its feed id and the next `seq` added.

### 10.3 Shapes for common data

| Domain | Nodes (`kind`) | Links | Activities |
| :-- | :-- | :-- | :-- |
| Service topology | services, gateways, databases | calls, reads | requests on links, errors on nodes |
| Infrastructure | hosts, racks, switches | cables, placement | alerts on nodes |
| Organisation | people, teams | reports-to, member-of | messages between people |
| Pipelines | stages, queues | flows | items moving along flows |

## 11. Checklist for a new source

- [ ] Choose remote, MCP or in-process (§5).
- [ ] Give each context an id, label, `streamable` and a params schema the form can show (§4.7).
- [ ] Use `kind` on nodes, links and activities; encoding rules, navigation and filters key on it.
- [ ] Put extra fields in `attrs`, declare them (`fields`, or the operator's `fieldPolicy`), and keep within 32 keys.
- [ ] Describe what the fields mean: labels, units, roles, and a health field with its value map (§4.6).
- [ ] Label kinds, give link kinds an `inverseLabel`, and give error-like activity kinds `outcome: 'error'`.
- [ ] Send `at` on snapshots and deltas when the source knows when something was true, and a short `activities`
      backlog on the snapshot if it has recent history.
- [ ] Send a snapshot first; send deltas for changes, not new snapshots.
- [ ] Give every activity a unique `id`, an `at`, a `kind`, and either a link or a node the graph holds.
- [ ] End a non-streaming feed with `complete`; end a failing one with `error`.
- [ ] For a remote source: resume after `Last-Event-ID`, keep `seq` increasing, stop work when the connection closes,
      and send heartbeats.
- [ ] Say what fields mean (`role`: health, magnitude, position with a coordinate, group) and what kinds mean
      (closeness, outcome, salience, direction): Events Graph draws and sounds them; there is no profile (§6.3).
- [ ] Check it against the reference examples: `examples/remote-source/` or `examples/mcp-source/`.
- [ ] For a remote source, run `npm run check-source -- <baseUrl>` until it says `conforms` (§5.1).
- [ ] Declare anything that changes data as a `write` with a `confirm` a person can judge, never as a read, and answer
      a repeated `Idempotency-Key` with the first answer (§4.8, §5.1). `check-source` never runs writes.
