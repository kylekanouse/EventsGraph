import { z } from 'zod'

// What a model call carries, the same whichever provider answers it.

const Text = z.string().max(200000)

const CallId = z.string().min(1).max(200)

const ToolName = z.string().max(100)

export const ModelToolCallSchema = z.object({ callId: CallId, name: ToolName, arguments: z.unknown() }).strict()

export const ChatMessageSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: Text }).strict(),
  z.object({ role: z.literal('assistant'), content: Text, toolCalls: z.array(ModelToolCallSchema).max(32).optional() }).strict(),
  z.object({ role: z.literal('tool'), callId: CallId, name: ToolName, content: Text }).strict(),
])

export const ModelToolSchema = z.object({ name: ToolName, description: z.string().max(2000), parameters: z.record(z.unknown()) }).strict()

export const ModelRequestSchema = z.object({
  system: z.string().max(50000),
  messages: z.array(ChatMessageSchema).min(1).max(200),
  tools: z.array(ModelToolSchema).max(64),
  options: z.object({ thinking: z.boolean(), maxTokens: z.number().int().min(1).max(32000), temperature: z.number().min(0).max(2).optional() }).strict(),
}).strict()

const Count = z.number().int().nonnegative().optional()

export const ModelEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), delta: z.string() }).strict(),
  z.object({ type: z.literal('thinking'), delta: z.string() }).strict(),
  z.object({ type: z.literal('tool_call'), callId: CallId, name: ToolName, arguments: z.unknown() }).strict(),
  z.object({ type: z.literal('usage'), inputTokens: Count, outputTokens: Count, cachedTokens: Count }).strict(),
  z.object({ type: z.literal('done'), reason: z.enum(['stop', 'tool_calls', 'length']) }).strict(),
  z.object({ type: z.literal('error'), message: z.string().max(2000), retryable: z.boolean() }).strict(),
])

export const ModelCapabilitiesSchema = z.object({ tools: z.boolean(), thinking: z.boolean(), vision: z.boolean(), contextTokens: z.number().int().positive().optional() }).strict()

export type ModelToolCall = z.infer<typeof ModelToolCallSchema>
export type ChatMessage = z.infer<typeof ChatMessageSchema>
export type ModelTool = z.infer<typeof ModelToolSchema>
export type ModelRequest = z.infer<typeof ModelRequestSchema>
export type ModelEvent = z.infer<typeof ModelEventSchema>
export type ModelCapabilities = z.infer<typeof ModelCapabilitiesSchema>
