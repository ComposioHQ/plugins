import { events, isMessageSkillRead, observeMessage, type Observation } from "../transcript";

const tools = {
  isSkillRead: isMessageSkillRead,
  isMcpAttempt: (tool: unknown) => /^mcp__(?:plugin_composio_)?composio__\w/i.test(String(tool)),
};

export function* observeRouting(stream: string): Generator<Observation> {
  const pendingReads = new Set<string>();

  for (const event of events(stream)) yield* observeMessage(event, pendingReads, tools);
}

export function hasCompletedTurn(stream: string): boolean {
  return events(stream).some((event) => event.type === "result" && event.is_error === false);
}
