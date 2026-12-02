# Example remote source

A remote source for Events Graph in one file, with no dependencies and no code from Events Graph. It speaks
contract v8 over HTTP and server-sent events, and serves as the conformance fixture for Events Graph's remote
adapter and as a starting point for a source of your own.

## Run

```
node server.mjs            # http://127.0.0.1:8070
node server.mjs --port 0   # any free port; the address is printed
```

`HOST` and `PORT` can also be set in the environment. With `EXAMPLE_REMOTE_TOKEN` set, every endpoint except
`/health` requires `Authorization: Bearer <token>`.

## Endpoints

| Method and path | Answers |
| :-- | :-- |
| `GET /eventsgraph/v2/manifest` | The manifest: the oracle, its two contexts, their parameter schemas, and for `topology` what its fields and kinds mean (a health field, a magnitude, labels, a unit, link phrases and closeness, outcomes), from which Events Graph draws it |
| `POST /eventsgraph/v2/contexts/{contextId}/query` | A `snapshot` message for the params in the body |
| `GET /eventsgraph/v2/contexts/topology/feed?params=<urlencoded JSON>` | A `text/event-stream`. Each event's `event:` is the message type, `id:` its `seq`, and `data:` the message |
| `GET /eventsgraph/v2/health` | `{ "ok": true }` |

The `topology` feed opens with a snapshot of a gateway, a database and `services` services, with its source time and
a short backlog of recent requests, then sends `rate` messages a second: requests on links (a slow one has outcome
`warning`), errors on services, and deltas that add, update and remove services, each with its source time. It
stops when the client disconnects. A reconnect that sends `Last-Event-ID` continues the `seq` from there and
starts again from a fresh snapshot.

## Connect it to Events Graph

Add it to Events Graph's `src/server/sources.json` (see `src/server/sources.example.json`) and restart the
Events Graph server:

```json
{
  "oracles": [
    {
      "id": "example-remote",
      "adapter": "http-sse",
      "baseUrl": "http://127.0.0.1:8070",
      "fieldPolicy": { "node": ["status", "weight"], "activity": [] }
    }
  ]
}
```

Its contexts then appear in the HUD's request list, with a form generated from each context's parameters. The
field policy above lets `status` and `weight` reach the browser and drops `owner` and `latencyMs`.
