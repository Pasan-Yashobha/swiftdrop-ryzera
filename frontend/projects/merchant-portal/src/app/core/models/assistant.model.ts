/** Delivery assistant: a chat that answers SwiftDrop questions by calling the backend's tools (MCP). */

/** One MCP tool the assistant used to answer. The user's token is never part of it. */
export interface ToolTrace {
  tool: string;
  arguments: Record<string, unknown>;
  failed: boolean;
}

export interface ChatReply {
  conversationId: string;
  reply: string;
  toolCalls: ToolTrace[];
}
