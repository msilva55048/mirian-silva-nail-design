export type ChatMessage = { role: "user" | "assistant"; content: string };
export type ToolArgs = Record<string, unknown>;
export type ToolResult = {
  result: unknown;
  links?: Array<{ label: string; url: string }>;
};
