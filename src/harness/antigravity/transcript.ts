import { events, isSkillPath, object, type Observation, type TranscriptEvent } from "../transcript";

function isMcpAttempt(tool: unknown, input: TranscriptEvent): boolean {
  const lazy =
    tool === "call_mcp_tool" && input.ServerName === "composio_composio" && typeof input.ToolName === "string";
  const eager = typeof tool === "string" && /^mcp_composio_composio_\w/.test(tool);

  return lazy || eager;
}

export function* observeRouting(stream: string): Generator<Observation> {
  const attempts = new Set<unknown>();

  for (const event of events(stream)) {
    const step = object(event.step_update);

    if (event.event !== "step_update" || step.step_type !== "tool") continue;

    const info = object(step.tool_info);
    const input = object(info.parameters);

    if (step.state === "DONE" && !info.error && step.tool_name === "view_file" && isSkillPath(input.AbsolutePath))
      yield "load";

    if (isMcpAttempt(step.tool_name, input) && !attempts.has(step.step_index)) {
      attempts.add(step.step_index);
      yield "mcp";
    }
  }
}

export function hasCompletedTurn(stream: string): boolean {
  return events(stream).some((event) => event.event === "result" && object(event.result).status === "SUCCESS");
}
