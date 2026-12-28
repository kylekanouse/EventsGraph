# Limitations

What Events Graph does not do, and what has not been tested. "Spec" is the [connector spec](CONNECTOR_SPEC.md).

## Headset

- A write cannot be confirmed in a headset: its row says *confirm on desktop*. A read the operator treats as a write
  shows its card on the desktop page too.
- Panel text is limited to the characters in the bundled font; others show as `?`.
- Lesson predictions work in flat views only.

## Scene, sources and data

- The panels are laid out for a desktop window. On a phone or another small screen they cover the scene.
- Events Graph has no login, and tells a source nothing about who agreed to a write. The source's own log names the
  account the oracle uses.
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
- It has been evaluated with one model, `gemma4:26b` on Ollama, which passed 288 of 290 runs of 22 requests over
  synthetic scenes, among them proposing a change and reporting that it was declined or refused. In one failed run it
  said it had moved the camera when it had not; in the other it gave no answer. That says nothing about other models.
- Asked in passing whether it can fix something, it sometimes asks in words whether to go ahead instead of proposing
  the change. Say yes, or ask for the change directly.
- That model sometimes writes its reasoning into an answer without marking where it ends. The last paragraph is then
  taken as the answer, so part of the answer can be missing or a sentence of reasoning can remain. The trace shows what
  was run.
- Undoing a view change restores the selection, layers and view, but not the camera.
- When LM Studio is not running, looking for it logs a refused connection in the browser console.

## Not yet tested

- **On a headset:** nothing has been, including the panels, menus, hand poses, grabbing, teleporting and frame rates.
- **By ear:** sound has been listened to in the shop demo only, so loudness, intervals and voices may still change.
- **In other browsers:** the shop demo has been tried by hand in Brave, Safari and Firefox on macOS. Everything else has
  been checked in Chromium only.
- **On Windows:** nothing has been, including `npm run demo`. On Linux the test suite runs in CI, and the demo has been
  started without a browser.
- **On other hardware:** frame rates are recorded for one desktop, where graphs up to 20,000 nodes held 60 fps. The
  supply network's and the mathematics demos' frame rates have not been measured. See the
  [benchmark results](../src/client/bench/README.md#results).
- **With people:** the lessons have not been tried with learners, and the sizes, durations and thresholds that mark
  something as notable or major are provisional.
