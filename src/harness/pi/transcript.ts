import { events, isSkillPath, object, type Observation } from "../transcript";

export function* observeRouting(stream: string): Generator<Observation> {
  const pendingReads = new Set<string>();

  for (const event of events(stream)) {
    const id = event.toolCallId;

    if (typeof id !== "string") continue;

    if (event.type === "tool_execution_start" && event.toolName === "read" && isSkillPath(object(event.args).path)) {
      pendingReads.add(id);
    }

    if (event.type === "tool_execution_end" && pendingReads.delete(id) && event.isError === false) yield "load";
  }
}
