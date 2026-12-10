import {
  events,
  isMessageSkillRead,
  isSkillName,
  isSkillPath,
  object,
  observeMessage,
  type Observation,
  type TranscriptEvent,
} from "../transcript";

function isSkillRead(tool: unknown, input: TranscriptEvent): boolean {
  return (tool === "skill" && isSkillName(input.skill)) || (tool === "read_file" && isSkillPath(input.path));
}

function isMcpAttempt(tool: unknown, input: TranscriptEvent): boolean {
  const target = tool === "use_tool" ? input.tool_name : tool;

  return typeof target === "string" && /^composio__\w/.test(target);
}

const messageTools = {
  isSkillRead: (tool: unknown, input: TranscriptEvent) => isMessageSkillRead(tool, input) || isSkillRead(tool, input),
  isMcpAttempt,
};

export function* observeRouting(stream: string): Generator<Observation> {
  const pendingReads = new Set<string>();

  for (const event of events(stream)) {
    if (event.type !== "tool_call" && event.type !== "tool_call_update") {
      yield* observeMessage(event, pendingReads, messageTools);
      continue;
    }

    const id = event.toolCallId;

    if (typeof id !== "string") continue;

    if (event.type === "tool_call") {
      const input = object(event.rawInput);

      if (isSkillRead(event.toolName, input)) pendingReads.add(id);

      if (isMcpAttempt(event.toolName, input)) yield "mcp";
    } else if (event.status === "failed" || event.status === "completed") {
      if (pendingReads.delete(id) && event.status === "completed" && object(event.rawOutput).success !== false)
        yield "load";
    }
  }
}

export function hasCompletedTurn(stream: string): boolean {
  return events(stream).some((event) => event.type === "result" && event.is_error === false);
}
