import { Option, Schema } from "effect";
import type { Harness } from "../../src/harness/registry";

type Row = Record<string, unknown>;
type Observation = "load" | "mcp";

export function object(value: unknown): Row {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
}
const decodeEvent = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));

export function* events(stream: string): Generator<Row> {
  for (const line of stream.split("\n")) {
    const event = decodeEvent(line);
    if (Option.isSome(event)) yield event.value;
  }
}

function skillPath(value: unknown) {
  return typeof value === "string" && /(?:^|\/)skills\/composio\/SKILL\.md$/.test(value);
}
function skillName(value: unknown) {
  return value === "composio" || value === "composio:composio";
}
function grokMcp(tool: unknown, input: Row) {
  const target = tool === "use_tool" ? input.tool_name : tool;
  return typeof target === "string" && /^composio__\w/.test(target);
}
function codexRead(item: Row) {
  if (item.type !== "command_execution" || item.exit_code !== 0 || typeof item.command !== "string") return false;
  // exec reports the shell invocation. Only a direct file read is evidence.
  const command = item.command.trim().replace(/^(?:\S*\/)?(?:bash|zsh|sh)\s+-l?c\s+(['"])(.*)\1$/, "$2");
  if (/[;&|`$<>\n]/.test(command)) return false;
  const match = /^(?:\S*\/)?(cat|sed|head)\s+(.+?)$/.exec(command);
  if (!match || !/(?:^|[ /'"])skills\/composio\/SKILL\.md['"]?$/.test(match[2])) return false;
  return match[1] === "cat" || (typeof item.aggregated_output === "string" && /^name:\s*composio\s*$/m.test(item.aggregated_output));
}

/** Yield observed transitions in stream order. Tool inventories and assistant prose do not establish a load. */
export function* observations(host: Harness["id"], stream: string): Generator<Observation> {
  const loads = new Set<string>();
  const attempts = new Set<unknown>();
  for (const event of events(stream)) {
    if (host === "codex") {
      const item = object(event.item);
      if (event.type === "item.completed" && codexRead(item)) yield "load";
      if ((event.type === "item.started" || event.type === "item.completed") && item.type === "mcp_tool_call" &&
          typeof item.tool === "string" && /^(?:plugin[_-]composio[_-])?composio$/i.test(String(item.server)) && !attempts.has(item.id)) {
        attempts.add(item.id);
        yield "mcp";
      }
      continue;
    }

    if (host === "pi") {
      const id = event.toolCallId;
      if (typeof id !== "string") continue;
      if (event.type === "tool_execution_start" && event.toolName === "read" && skillPath(object(event.args).path)) loads.add(id);
      if (event.type === "tool_execution_end" && loads.delete(id) && event.isError === false) yield "load";
      continue;
    }

    if (host === "antigravity") {
      const step = object(event.step_update);
      if (event.event !== "step_update" || step.step_type !== "tool") continue;
      const info = object(step.tool_info);
      const input = object(info.parameters);
      if (step.state === "DONE" && !info.error && step.tool_name === "view_file" && skillPath(input.AbsolutePath)) yield "load";
      const lazy = step.tool_name === "call_mcp_tool" && input.ServerName === "composio_composio" && typeof input.ToolName === "string";
      const eager = typeof step.tool_name === "string" && /^mcp_composio_composio_\w/.test(step.tool_name);
      if ((lazy || eager) && !attempts.has(step.step_index)) {
        attempts.add(step.step_index);
        yield "mcp";
      }
      continue;
    }

    if (host === "grok" && (event.type === "tool_call" || event.type === "tool_call_update")) {
      const id = event.toolCallId;
      if (typeof id !== "string") continue;
      if (event.type === "tool_call") {
        const input = object(event.rawInput);
        if ((event.toolName === "skill" && skillName(input.skill)) || (event.toolName === "read_file" && skillPath(input.path))) loads.add(id);
        if (grokMcp(event.toolName, input)) yield "mcp";
      } else if (event.status === "failed" || event.status === "completed") {
        if (loads.delete(id) && event.status === "completed" && object(event.rawOutput).success !== false) yield "load";
      }
      continue;
    }

    const content = object(event.message).content;
    if (!Array.isArray(content)) continue;
    for (const entry of content) {
      const block = object(entry);
      if (event.type === "assistant" && block.type === "tool_use") {
        const input = object(block.input);
        const useSkill = (block.name === "Skill" || (host === "grok" && block.name === "skill")) && skillName(input.skill);
        const readSkill = (block.name === "Read" && skillPath(input.file_path)) ||
          (host === "grok" && block.name === "read_file" && skillPath(input.path));
        if (typeof block.id === "string" && (useSkill || readSkill)) loads.add(block.id);
        if (host === "grok" ? grokMcp(block.name, input) : /^mcp__(?:plugin_composio_)?composio__\w/i.test(String(block.name))) yield "mcp";
      } else if (event.type === "user" && block.type === "tool_result" && typeof block.tool_use_id === "string" &&
          loads.delete(block.tool_use_id) && block.is_error !== true) yield "load";
    }
  }
}
