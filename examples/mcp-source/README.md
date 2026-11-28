# Example MCP source

An MCP server that Events Graph can use as a source. It shows the three ways an MCP server can feed a graph:
a tool that answers in contract v2, a tool that answers in its own shape, and a resource that changes and tells
its subscribers. It uses the MCP TypeScript SDK and no code from Events Graph.

## Run

Events Graph starts it for you when it is listed in `src/server/sources.json` with a stdio transport. To run it
yourself:

```
node server.mjs                 # MCP over stdio
node server.mjs --http 0        # MCP over streamable HTTP on any free port; the URL is printed to stderr
node server.mjs --tick 500      # change the racks resource every 500 ms (default 2000)
```

From this repository it uses the SDK installed at the root. On its own, run `npm install` here first.

## What it offers

| Name | Kind | Answers |
| :-- | :-- | :-- |
| `get_topology` | Tool, `services` (integer 3 to 40, default 8) | A contract v2 `snapshot`: a gateway, a database and the services, in `structuredContent` and as text |
| `list_hosts` | Tool, `region` (`north` or `south`, required) | `{ region, hosts: [{ name, role, load }], cables: [{ from, to }] }` as text |
| `inventory://racks` | Resource, subscribable | `{ racks: [{ id, label }], machines: [{ name, rack, status }] }`. Every tick it adds, removes or changes a machine and sends `notifications/resources/updated` to subscribers |

## Configure it in Events Graph

```json
{
  "id": "example-mcp",
  "adapter": "mcp",
  "label": "Example MCP source",
  "transport": { "type": "stdio", "command": "node", "args": ["examples/mcp-source/server.mjs"] },
  "contexts": [
    { "id": "topology", "tool": "get_topology" },
    { "id": "hosts", "tool": "list_hosts",
      "mapping": { "nodes": "hosts[].{id: name, label: name, kind: role, attrs: {load: load}}",
                   "links": "cables[].{source: from, target: to}" } },
    { "id": "racks", "label": "Racks (live)", "resource": "inventory://racks", "subscribe": true,
      "mapping": { "nodes": "[racks[].{id: id, label: label, kind: `rack`}, machines[].{id: name, label: name, kind: `machine`, attrs: {status: status}}][]",
                   "links": "machines[].{source: rack, target: name}" } }
  ],
  "fieldPolicy": { "node": ["status", "load"] }
}
```

`topology` needs no mapping because the tool already answers in contract v2. `hosts` and `racks` use
[JMESPath](https://jmespath.org/) expressions to pick nodes and links out of the server's own JSON. Events Graph
turns each update of `racks` into a delta, so the scene changes in place.
