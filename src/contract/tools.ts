import { z } from './zod'

// read: no effect. view: changes only this viewer's view, and can be undone. consequential: loads data, calls a
// source, or adds to the viewer's overlay. write: changes data at a source, and runs only once the viewer agrees to
// the source's own description of it.
export type RiskLevel = 'read' | 'view' | 'consequential' | 'write'

export type RunsIn = 'page' | 'server'

export type Audience = 'assistant' | 'mcp'

export type ToolInput = z.ZodObject<z.ZodRawShape>

// How one audience sees a tool: its name, what it reads, and what it takes.
export interface ToolSurface {
  name: string
  title?: string
  description: string
  input: ToolInput
}

export interface ToolSpec {
  id: string
  title: string
  risk: RiskLevel
  runsIn: RunsIn
  assistant?: ToolSurface
  mcp?: ToolSurface
}

export type JsonSchema = Record<string, unknown>

// Assistant tools name entities by handle (n12, l3), which the page maps back to ids; MCP tools name them by id.
export const NODE_HANDLE = /^n\d{1,6}$/

export const LINK_HANDLE = /^l\d{1,6}$/

// Built on first use, so a bundle that never calls tools() leaves zod out.
const build = (): ToolSpec[] => {

  const NodeHandle = z.string().regex(NODE_HANDLE).describe('A node handle such as n12, from the scene data or a tool result')

  const LinkHandle = z.string().regex(LINK_HANDLE).describe('A link handle such as l3, from the scene data or a tool result')

  const Params = z.record(z.string(), z.unknown())

  const Session = z.string().max(100).optional().describe('Session id from list_sessions; may be left out when only one viewer allows agent control')

  const Feed = z.string().max(256).optional().describe('Feed id, when the session has several open')

  const empty = (): ToolInput => z.object({})

  return [
    {
      id: 'describe_scene', title: 'Describe the scene', risk: 'read', runsIn: 'page',
      assistant: {
        name: 'describe_scene',
        description: 'Counts by kind, health, the entities in the worst state, the view, the filter and the selection, with a list of entities',
        input: z.object({
          kind: z.string().max(256).optional().describe('List only entities of this kind'),
          limit: z.number().int().min(0).max(50).optional().describe('How many entities to list, 20 if left out'),
        }),
      },
      mcp: {
        name: 'describe_scene',
        description: 'Node and link counts, counts by kind, the focused node and the filter, and a list of nodes',
        input: z.object({
          kind: z.string().max(256).optional().describe('List only nodes of this kind'),
          limit: z.number().int().min(0).max(500).default(50).describe('How many nodes to list'),
          session: Session,
        }),
      },
    },
    {
      id: 'get_details', title: 'Get details', risk: 'read', runsIn: 'page',
      assistant: {
        name: 'get_details',
        description: 'Everything shown about one node or link: its fields with labels and units, its connections, recent activity and the actions it offers. Give node or link',
        input: z.object({ node: NodeHandle.optional(), link: LinkHandle.optional() }),
      },
      mcp: {
        name: 'describe_entity',
        title: 'Describe an entity',
        description: 'What the viewer\'s details panel shows for a node or a link: fields with labels and units, connections, recent activity and available actions',
        input: z.object({
          node: z.string().max(256).optional().describe('Node id, or its exact label'),
          link: z.object({ source: z.string().max(256), target: z.string().max(256) }).optional().describe('Link ends, for a link'),
          session: Session,
        }),
      },
    },
    {
      id: 'find', title: 'Find', risk: 'read', runsIn: 'page',
      assistant: {
        name: 'find',
        description: 'Nodes whose label or id matches some text, best match first',
        input: z.object({
          query: z.string().min(1).max(100).describe('Text to look for'),
          limit: z.number().int().min(1).max(20).optional().describe('How many to return, 8 if left out'),
        }),
      },
      mcp: {
        name: 'find',
        description: 'Nodes whose label or id matches some text, best match first, as the HUD\'s Find box ranks them',
        input: z.object({
          query: z.string().min(1).max(100).describe('Text to look for'),
          limit: z.number().int().min(1).max(50).default(8).describe('How many to return'),
          session: Session,
        }),
      },
    },
    {
      id: 'query_scene', title: 'Query the scene', risk: 'read', runsIn: 'page',
      assistant: {
        name: 'query_scene',
        description: 'Nodes of one kind with their field values, optionally only those with given values, sorted by a field, largest first unless order is asc. Use it to find the largest, smallest or most of something',
        input: z.object({
          kind: z.string().max(256).describe('A kind from the scene data'),
          where: z.record(z.string(), z.union([z.string().max(200), z.number(), z.boolean()])).optional().describe('Field values every node must have, by field key'),
          sort: z.string().max(100).optional().describe('A field key to sort by'),
          order: z.enum(['desc', 'asc']).optional(),
          limit: z.number().int().min(1).max(50).optional().describe('How many to return, 10 if left out'),
        }),
      },
    },
    {
      id: 'recent_events', title: 'Recent events', risk: 'read', runsIn: 'page',
      assistant: {
        name: 'recent_events',
        description: 'What the live stream brought, newest first: events (kind, entities, magnitude, whether an error), nodes added, removed or changed, and the text reads answered, from the last few hundred entries the viewer\'s log keeps, with counts by kind. Optionally only one node or link, one kind of event, one kind of entry, errors, or the last so many seconds',
        input: z.object({
          node: NodeHandle.optional(),
          link: LinkHandle.optional(),
          kind: z.string().max(256).optional().describe('A kind of event from the context'),
          entry: z.enum(['activity', 'added', 'removed', 'changed', 'message']).optional().describe('activity for events; added, removed or changed for nodes; message for text a read answered'),
          errors: z.boolean().optional().describe('Only events that are errors'),
          seconds: z.number().int().min(1).max(86400).optional().describe('Only the last so many seconds'),
          limit: z.number().int().min(1).max(50).optional().describe('How many entries to return, 20 if left out'),
        }),
      },
      mcp: {
        name: 'recent_events',
        description: 'What the viewer\'s live stream brought, newest first, from the last 500 entries the page\'s event log keeps: events (kind, nodes or link, magnitude, attributes, whether an error), nodes added, removed or changed, and the text reads answered, with counts by kind. Optionally only one node or link, one kind of event, one kind of entry, errors, or the last so many seconds',
        input: z.object({
          node: z.string().max(256).optional().describe('Node id, or its exact label'),
          link: z.object({ source: z.string().max(256), target: z.string().max(256) }).optional().describe('Link ends, for a link'),
          kind: z.string().max(256).optional().describe('A kind of event from the context'),
          entry: z.enum(['activity', 'added', 'removed', 'changed', 'message']).optional().describe('activity for events; added, removed or changed for nodes; message for text a read answered'),
          errors: z.boolean().optional().describe('Only events that are errors'),
          seconds: z.number().int().min(1).max(86400).optional().describe('Only the last so many seconds'),
          limit: z.number().int().min(1).max(100).default(20).describe('How many entries to return'),
          session: Session,
        }),
      },
    },
    {
      id: 'query_world', title: 'Query the world', risk: 'read', runsIn: 'server',
      mcp: {
        name: 'query_world',
        description: 'Lists the entities a viewer\'s feed holds (the shared world and their own overlay), by type and property values',
        input: z.object({
          type: z.string().max(100).optional().describe('An ontology type, the nodes\' kind'),
          where: z.record(z.string(), z.union([z.string().max(200), z.number(), z.boolean()])).optional().describe('Property values every entity must have'),
          limit: z.number().int().min(0).max(500).default(50).describe('How many entities to list'),
          feed: Feed,
          session: Session,
        }),
      },
    },
    {
      id: 'list_sources', title: 'List sources', risk: 'read', runsIn: 'page',
      assistant: {
        name: 'list_sources',
        description: 'The data sources this viewer can open, their contexts with parameters, and the read actions each context offers',
        input: empty(),
      },
      mcp: {
        name: 'list_oracles',
        title: 'List oracles',
        description: 'Data sources and their contexts, with each context\'s parameters',
        input: empty(),
      },
    },
    {
      id: 'focus', title: 'Focus', risk: 'view', runsIn: 'page',
      assistant: {
        name: 'focus',
        description: 'Selects a node and moves the camera to it, or selects a link. Give node or link',
        input: z.object({ node: NodeHandle.optional(), link: LinkHandle.optional() }),
      },
      mcp: {
        name: 'focus_node',
        title: 'Focus a node',
        description: 'Focuses a node in the viewer\'s scene and moves the camera to it',
        input: z.object({ node: z.string().max(256).describe('Node id, or its exact label'), session: Session }),
      },
    },
    {
      id: 'filter_kinds', title: 'Filter by kind', risk: 'view', runsIn: 'page',
      assistant: {
        name: 'filter_kinds',
        description: 'Shows only nodes of the given kinds; an empty list shows every kind again',
        input: z.object({ kinds: z.array(z.string().max(256)).max(100).describe('Kinds to show, from the scene data') }),
      },
      mcp: {
        name: 'filter_kinds',
        description: 'Shows only nodes of the given kinds; leave kinds out to show every node again',
        input: z.object({ kinds: z.array(z.string().max(256)).max(100).optional().describe('Kinds to show'), session: Session }),
      },
    },
    {
      id: 'choose_view', title: 'Choose a view', risk: 'view', runsIn: 'page',
      assistant: {
        name: 'choose_view',
        description: 'Switches to one of the views the scene data lists',
        input: z.object({ view: z.string().max(100).describe('A view id from the scene data') }),
      },
      mcp: {
        name: 'choose_view',
        description: 'Switches the viewer to one of the open context\'s views; describe_scene lists them',
        input: z.object({ view: z.string().max(100).describe('View id'), session: Session }),
      },
    },
    {
      id: 'set_layers', title: 'Show or hide layers', risk: 'view', runsIn: 'page',
      assistant: {
        name: 'set_layers',
        description: 'Shows, hides or solos layers by the ids describe_scene lists; solo draws only that layer\'s nodes',
        input: z.object({
          show: z.array(z.string().max(100)).max(50).optional().describe('Layer ids to show'),
          hide: z.array(z.string().max(100)).max(50).optional().describe('Layer ids to hide'),
          solo: z.string().max(100).optional().describe('A layer id to show alone'),
        }),
      },
      mcp: {
        name: 'set_layers',
        description: 'Shows, hides or solos the viewer\'s layers by the ids describe_scene lists; solo draws only that layer\'s nodes. Ids the scene does not have are named in the refusal, and the rest apply',
        input: z.object({
          show: z.array(z.string().max(100)).max(50).optional().describe('Layer ids to show'),
          hide: z.array(z.string().max(100)).max(50).optional().describe('Layer ids to hide'),
          solo: z.string().max(100).optional().describe('A layer id to show alone'),
          session: Session,
        }),
      },
    },
    {
      id: 'home', title: 'Home', risk: 'view', runsIn: 'page',
      assistant: { name: 'home', description: 'Moves the camera back to the view\'s home position', input: empty() },
      mcp: { name: 'home', description: 'Moves the viewer\'s camera back to the view\'s home position', input: z.object({ session: Session }) },
    },
    {
      id: 'set_camera', title: 'Set the camera', risk: 'view', runsIn: 'page',
      mcp: {
        name: 'set_camera',
        description: 'Moves the viewer\'s desktop camera to look from position at target, in the scene\'s coordinates; describe_scene gives the camera and the bounds it may move in. A target outside the bounds, or a position more than four radii from their centre, is brought inside, and the answer says so. home moves it back. A viewer in a headset is refused',
        input: z.object({
          position: z.tuple([z.number(), z.number(), z.number()]).describe('Where the camera stands: [x, y, z]'),
          target: z.tuple([z.number(), z.number(), z.number()]).describe('What it looks at: [x, y, z]'),
          session: Session,
        }),
      },
    },
    {
      id: 'open_context', title: 'Open a context', risk: 'consequential', runsIn: 'page',
      assistant: {
        name: 'open_context',
        description: 'Opens one of the listed contexts, replacing what the scene shows. Call it as soon as the viewer asks: the interface asks the viewer to confirm, so do not ask in your reply',
        input: z.object({
          oracle: z.string().max(100).describe('Source id from list_sources'),
          context: z.string().max(100).describe('Context id from list_sources'),
          params: Params.optional().describe('Parameters, per the context\'s parameters'),
        }),
      },
      mcp: {
        name: 'open_feed',
        title: 'Open a feed',
        description: 'Loads a context into a viewer\'s scene, as if the viewer had requested it in the HUD',
        input: z.object({
          oracle: z.string().max(100).describe('Oracle id from list_oracles'),
          context: z.string().max(100).describe('Context id from list_oracles'),
          params: Params.optional().describe('Parameters, per the context\'s params schema'),
          session: Session,
        }),
      },
    },
    {
      id: 'run_read', title: 'Run a read action', risk: 'consequential', runsIn: 'server',
      assistant: {
        name: 'run_read',
        description: 'Runs a read action the scene data lists, on a node, a link or the whole scene, and returns its answer; what it finds may join the viewer\'s view. Call it as soon as the viewer asks: the interface asks the viewer to confirm',
        input: z.object({
          action: z.string().max(100).describe('Action id from the scene data or get_details'),
          node: NodeHandle.optional(),
          link: LinkHandle.optional(),
          params: Params.optional().describe('Parameters, per the action\'s parameters'),
        }),
      },
    },
    {
      id: 'propose_write', title: 'Propose a write', risk: 'write', runsIn: 'server',
      assistant: {
        name: 'propose_write',
        description: 'Proposes a write action the scene data lists, on a node, a link or the whole scene. The viewer is shown the source\'s own description of the change and agrees or declines; the result says which, and what the source answered. Propose one only when the viewer asks for that change',
        input: z.object({
          action: z.string().max(100).describe('Write action id from the scene data or get_details'),
          node: NodeHandle.optional(),
          link: LinkHandle.optional(),
          params: Params.optional().describe('Parameters, per the action\'s parameters'),
        }),
      },
    },
    {
      id: 'run_intent', title: 'Run a read intent', risk: 'consequential', runsIn: 'server',
      mcp: {
        name: 'run_intent',
        description: 'Runs a read intent a context declares (list_oracles shows them) on a node, a link or the whole scene, and returns its answer. A composite\'s intent runs on every source that can, or the one that holds the entity, and names any that failed; what is found joins the viewer\'s view. Only reads the operator allows run',
        input: z.object({
          intent: z.string().max(100).describe('Intent id, from the context\'s intents'),
          node: z.string().max(256).optional().describe('Node id, for an intent on a node'),
          link: z.object({ source: z.string().max(256), target: z.string().max(256) }).optional().describe('Link ends, for an intent on a link'),
          params: Params.optional().describe('Parameters, per the intent\'s params schema'),
          feed: Feed,
          session: Session,
        }),
      },
    },
    {
      id: 'close_feeds', title: 'Close feeds', risk: 'consequential', runsIn: 'server',
      mcp: { name: 'close_feed', description: 'Stops every feed a viewer has open; the scene keeps what it shows', input: z.object({ session: Session }) },
    },
    {
      id: 'list_sessions', title: 'List sessions', risk: 'read', runsIn: 'server',
      mcp: { name: 'list_sessions', description: 'Viewers who have allowed agent control, with the feeds each has open', input: empty() },
    },
  ]
}

let built: ToolSpec[] | undefined

/**
 * tools
 *
 * @description Every tool an agent or the in-app assistant may call, described once: what it risks, where it runs,
 *              and how each audience sees it. Descriptions use generic words only; a domain's words reach a model at
 *              runtime, from the ontology and labels.
 */

export const tools = (): ToolSpec[] => { built ??= build(); return built }

export const toolsFor = (audience: Audience): Array<ToolSpec & Required<Pick<ToolSpec, Audience>>> =>
  tools().filter((spec): spec is ToolSpec & Required<Pick<ToolSpec, Audience>> => spec[audience] !== undefined)

export const toolSchema = (input: ToolInput): JsonSchema => {
  const schema = z.toJSONSchema(input, { io: 'input' }) as JsonSchema
  delete schema.$schema
  return schema
}
