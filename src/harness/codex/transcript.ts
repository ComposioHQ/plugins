import { events, object, type Observation, type TranscriptEvent } from "../transcript";

function isCompletedSkillRead(item: TranscriptEvent): boolean {
  if (item.type !== "command_execution" || item.exit_code !== 0 || typeof item.command !== "string") return false;

  // exec reports the shell invocation. Only a direct file read is evidence.
  const command = item.command.trim().replace(/^(?:\S*\/)?(?:bash|zsh|sh)\s+-l?c\s+(['"])(.*)\1$/, "$2");

  if (/[;&|`$<>\n]/.test(command)) return false;

  const match = /^(?:\S*\/)?(cat|sed|head)\s+(.+?)$/.exec(command);

  if (!match || !/(?:^|[ /'"])skills\/composio\/SKILL\.md['"]?$/.test(match[2])) return false;

  return (
    match[1] === "cat" ||
    (typeof item.aggregated_output === "string" && /^name:\s*composio\s*$/m.test(item.aggregated_output))
  );
}

function isMcpAttempt(event: TranscriptEvent, item: TranscriptEvent): boolean {
  return (
    (event.type === "item.started" || event.type === "item.completed") &&
    item.type === "mcp_tool_call" &&
    typeof item.tool === "string" &&
    /^(?:plugin[_-]composio[_-])?composio$/i.test(String(item.server))
  );
}

export function* observeRouting(stream: string): Generator<Observation> {
  const attempts = new Set<unknown>();

  for (const event of events(stream)) {
    const item = object(event.item);

    if (event.type === "item.completed" && isCompletedSkillRead(item)) yield "load";

    if (isMcpAttempt(event, item) && !attempts.has(item.id)) {
      attempts.add(item.id);
      yield "mcp";
    }
  }
}

export function hasCompletedTurn(stream: string): boolean {
  return events(stream).some((event) => event.type === "turn.completed");
}
