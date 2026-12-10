import { Option, Schema } from "effect";

export type TranscriptEvent = Record<string, unknown>;
export type Observation = "load" | "mcp";

export function object(value: unknown): TranscriptEvent {
  // SAFETY: TranscriptEvent only promises that string-keyed reads return unknown values.
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as TranscriptEvent) : {};
}

const decodeEvent = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));

export function* events(stream: string): Generator<TranscriptEvent> {
  for (const line of stream.split("\n")) {
    const event = decodeEvent(line);

    if (Option.isSome(event)) yield event.value;
  }
}

export function isSkillPath(value: unknown): boolean {
  return typeof value === "string" && /(?:^|\/)skills\/composio\/SKILL\.md$/.test(value);
}

export function isSkillName(value: unknown): boolean {
  return value === "composio" || value === "composio:composio";
}

export function isMessageSkillRead(tool: unknown, input: TranscriptEvent): boolean {
  return (tool === "Skill" && isSkillName(input.skill)) || (tool === "Read" && isSkillPath(input.file_path));
}

interface MessageTools {
  isSkillRead(tool: unknown, input: TranscriptEvent): boolean;
  isMcpAttempt(tool: unknown, input: TranscriptEvent): boolean;
}

export function* observeMessage(
  event: TranscriptEvent,
  pendingReads: Set<string>,
  tools: MessageTools,
): Generator<Observation> {
  const content = object(event.message).content;

  if (!Array.isArray(content)) return;

  for (const entry of content) {
    const block = object(entry);

    if (event.type === "assistant" && block.type === "tool_use") {
      const input = object(block.input);

      if (typeof block.id === "string" && tools.isSkillRead(block.name, input)) pendingReads.add(block.id);

      if (tools.isMcpAttempt(block.name, input)) yield "mcp";
    } else if (
      event.type === "user" &&
      block.type === "tool_result" &&
      typeof block.tool_use_id === "string" &&
      pendingReads.delete(block.tool_use_id) &&
      block.is_error !== true
    ) {
      yield "load";
    }
  }
}
