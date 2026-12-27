# Limitations

What Events Graph does not do, and what has not been tested. "Spec" is the [connector spec](CONNECTOR_SPEC.md).

## Headset

- A write cannot be confirmed in a headset: its row says *confirm on desktop*. A read the operator treats as a write
  shows its card on the desktop page too.
- Panel text is limited to the characters in the bundled font; others show as `?`.
- Lesson predictions work in flat views only.

## Scene, sources and data

- A page shows one scene. Two scenes side by side need two windows.
- Data a viewer adds in the browser is not remembered across reloads or shared with a room, and the server cannot
  answer questions about it.
- Writes run from remote sources only, not from MCP, translated or in-process sources.
- A source's claim about where a node came from (`provenance`) is not verified (spec, §4.1).
- In a composite context, a source can attach activity only to its own nodes. A log about another source's entities
  belongs in a translated source that takes that source as an input.
- Reloading the configuration reconnects any source whose entry changed, even if only its policy did.
- Limits on opening feeds and running intents are per connection, so a client that reconnects starts afresh
  (spec, §7).
- The operator menu runs controls with no parameters or one choice from a list; others need the HTTP API.
- A lesson runs for one viewer; a room cannot follow it together.
- The Overview's graph algorithms run over what is shown, count every link as 1, and mark at most 500 nodes and edges.
- Routing trails travel from provider to customer, which is not always the way the announcement spread.
- At the supply network's largest size, a supplier failure barely reaches the stores; the stories are tuned for
  `small` and `medium`.
- **Data terms.** The routing source is off unless `EVENTSGRAPH_ROUTING=on`. Settle its terms before showing it publicly: RIPEstat asks that research use be
  notified to the RIPE NCC, and which CAIDA agreement covers AS Rank has not been confirmed. The earthquake credits
  (USGS public domain, EMSC CC BY 4.0) have not been checked against the agencies' published terms.

## Assistant

- It has no headset panel.
- OpenRouter is the only cloud provider. Its sign-in and calls have not been tried with a real account.
- It has been evaluated with one model, `gemma4:26b` on Ollama, which passed 110 of 110 runs over a synthetic scene.
  That says nothing about other models.
- Undoing a view change restores the selection, layers and view, but not the camera.
- When LM Studio is not running, looking for it logs a refused connection in the browser console.

## Not yet tested

- **On a headset:** nothing has been, including the panels, menus, hand poses, grabbing, teleporting and frame rates.
- **By ear:** sound has been checked only by automated tests and headless in Chromium, so loudness, intervals and
  voices may change.
- **In other browsers:** everything has been checked in Chromium only.
- **On other hardware:** frame rates are recorded for one desktop, where graphs up to 20,000 nodes held 60 fps. The
  supply network's and the mathematics demos' frame rates have not been measured. See the
  [benchmark results](../src/client/bench/README.md#results).
- **With people:** the lessons have not been tried with learners, and the sizes, durations and thresholds that mark
  something as notable or major are provisional.
