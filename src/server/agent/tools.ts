import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { toolsFor } from '../../contract/tools'
import SceneControl from './SceneControl'

type Handler = (control: SceneControl, input: any) => unknown

// One handler per tool id; every MCP tool in the contract must have one.
export const MCP_HANDLERS: Record<string, Handler> = {
  list_sessions: (control) => control.listSessions(),
  list_sources: (control) => control.listOracles(),
  open_context: (control, input) => control.openFeed(input),
  close_feeds: (control, input) => control.closeFeeds(input),
  focus: (control, input) => control.focusNode(input),
  filter_kinds: (control, input) => control.filterKinds(input),
  describe_scene: (control, input) => control.describeScene(input),
  query_world: (control, input) => control.queryWorld(input),
  run_intent: (control, input) => control.runIntent(input),
  get_details: (control, input) => control.describeEntity(input),
  find: (control, input) => control.find(input),
  recent_events: (control, input) => control.recentEvents(input),
  choose_view: (control, input) => control.chooseView(input),
  set_layers: (control, input) => control.setLayers(input),
  home: (control, input) => control.home(input),
  set_camera: (control, input) => control.setCamera(input),
}

const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] })

export const registerTools = (server: McpServer, control: SceneControl): void => {
  for (const spec of toolsFor('mcp')) {
    const handler = MCP_HANDLERS[spec.id]
    if (!handler) { throw new Error(`no handler for the MCP tool ${spec.mcp.name}`) }
    const shape = spec.mcp.input.shape
    server.registerTool(spec.mcp.name, {
      title: spec.mcp.title ?? spec.title,
      description: spec.mcp.description,
      ...(Object.keys(shape).length ? { inputSchema: shape } : {}),
    }, async (input: unknown) => result(await handler(control, input)))
  }
}
