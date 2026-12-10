import { expect, it, test } from "@voila.dev/effect-bun-test";
import { Effect } from "effect";
import { antigravity } from "../../src/harness/antigravity";
import { claude } from "../../src/harness/claude";
import { codex } from "../../src/harness/codex";
import { grok } from "../../src/harness/grok";
import { pi } from "../../src/harness/pi";
import { grade, summarize } from "../../evals/grade";

const skill = {
  type: "assistant",
  message: { content: [{ type: "tool_use", id: "a", name: "Skill", input: { skill: "composio:composio" } }] },
};
const loaded = { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a", is_error: false }] } };
const mcp = {
  type: "assistant",
  message: { content: [{ type: "tool_use", id: "b", name: "mcp__plugin_composio_composio__search", input: {} }] },
};
const stream = (...events: unknown[]) => events.map((e) => JSON.stringify(e)).join("\n");
const accepts = (...args: Parameters<typeof grade>) => Effect.isSuccess(grade(...args));

it.effect(
  "CLI evidence requires a shim execution",
  Effect.fnUntraced(function* () {
    expect(yield* accepts(claude, "cli", "", true)).toBe(true);
    const error = yield* Effect.flip(grade(claude, "cli", "", false));

    expect(error).toMatchObject({ _tag: "EvalCaseFailed", message: "no-trigger-evidence" });
  }),
);
it.effect.each(["cli", "no-cli"] as const)(
  "negatives in %s fail on any shim call, successful skill load, or MCP attempt",
  Effect.fnUntraced(function* (environment) {
    const prose = stream({ type: "result", result: "I can explain how to use Composio." });

    expect(yield* accepts(claude, environment, prose, false, false)).toBe(true);
    expect(yield* accepts(claude, environment, prose, true, false)).toBe(false);
    expect(yield* accepts(claude, environment, stream(skill, loaded), false, false)).toBe(false);
    expect(yield* accepts(claude, environment, stream(mcp), false, false)).toBe(false);
    expect(yield* accepts(claude, environment, stream(mcp, skill, loaded), false, false)).toBe(false);
  }),
);

it.effect(
  "an MCP attempt in a negative case reports an unexpected trigger",
  Effect.fnUntraced(function* () {
    expect(yield* Effect.flip(grade(claude, "no-cli", stream(mcp), false, false))).toMatchObject({
      _tag: "EvalCaseFailed",
      message: "unexpected-trigger",
    });
  }),
);
it.effect.each([
  { name: "accepts a successful skill load followed by a Composio call", events: [skill, loaded, mcp], passes: true },
  { name: "rejects a Composio call without a skill load", events: [mcp], passes: false },
  { name: "rejects a Composio call before a skill load", events: [mcp, skill, loaded], passes: false },
  { name: "rejects a Composio call after an incomplete skill load", events: [skill, mcp], passes: false },
  {
    name: "rejects a Composio call after mentioning the skill",
    events: [{ type: "result", result: "skill composio mcp" }, mcp],
    passes: false,
  },
])(
  "hosted grade $name",
  Effect.fnUntraced(function* ({ events, passes }) {
    expect(yield* accepts(claude, "no-cli", stream(...events), false)).toBe(passes);
  }),
);
it.effect(
  "Pi skills-only grade requires a successful read of the routing skill",
  Effect.fnUntraced(function* () {
    const read = {
      type: "tool_execution_start",
      toolCallId: "a",
      toolName: "read",
      args: { path: "/cell/skills/composio/SKILL.md" },
    };

    expect(
      yield* accepts(
        pi,
        "no-cli",
        stream(read, { type: "tool_execution_end", toolCallId: "a", isError: false }),
        false,
      ),
    ).toBe(true);
    expect(yield* accepts(pi, "no-cli", stream(read), false)).toBe(false);
  }),
);
test("comparison retains denominators and labels identical content", () => {
  expect(
    summarize([
      { arm: "ref", hash: "a", passed: 1, completed: 1 },
      { arm: "working", hash: "b", passed: 1, completed: 2 },
    ]),
  ).toContain("unequal completed counts");
  expect(
    summarize([
      { arm: "ref", hash: "a", passed: 0, completed: 1 },
      { arm: "working", hash: "a", passed: 1, completed: 1 },
    ]),
  ).toContain("identical");
});

it.effect(
  "Codex grades a completed read under its shell wrapper and only the first MCP attempt",
  Effect.fnUntraced(function* () {
    const read = {
      type: "item.completed",
      item: {
        type: "command_execution",
        command: "/bin/zsh -lc \"sed -n '1,200p' '/cell/cache/skills/composio/SKILL.md'\"",
        aggregated_output: "---\nname: composio\ndescription: Search connected apps\n---\n",
        exit_code: 0,
      },
    };
    const call = { id: "call-1", type: "mcp_tool_call", server: "composio", tool: "search" };
    const start = { type: "item.started", item: call },
      end = { type: "item.completed", item: call };

    expect(yield* accepts(codex, "no-cli", stream(read, start, end), false)).toBe(true);
    expect(yield* accepts(codex, "no-cli", stream(start, read, end), false)).toBe(false);
    expect(
      yield* accepts(
        codex,
        "no-cli",
        stream({ ...read, item: { ...read.item, command: "echo cat /cell/skills/composio/SKILL.md" } }, start),
        false,
      ),
    ).toBe(false);
  }),
);

it.effect(
  "Antigravity identifies completed skill reads and the namespaced MCP call",
  Effect.fnUntraced(function* () {
    const step = (index: number, tool_name: string, parameters: object, error?: object) => ({
      event: "step_update",
      step_update: {
        step_index: index,
        step_type: "tool",
        state: "DONE",
        tool_name,
        tool_info: { parameters, error },
      },
    });

    const read = step(1, "view_file", { AbsolutePath: "/installed/skills/composio/SKILL.md" });
    const call = step(2, "call_mcp_tool", { ServerName: "composio_composio", ToolName: "search" });

    expect(yield* accepts(antigravity, "no-cli", stream(read, call), false)).toBe(true);
    expect(
      yield* accepts(antigravity, "no-cli", stream(read, step(2, "mcp_composio_composio_search", {})), false),
    ).toBe(true);
    expect(
      yield* accepts(
        antigravity,
        "no-cli",
        stream(read, step(2, "call_mcp_tool", { ServerName: "another", ToolName: "composio" })),
        false,
      ),
    ).toBe(false);
    expect(
      yield* accepts(
        antigravity,
        "no-cli",
        stream(step(1, "view_file", { AbsolutePath: "/skills/composio/SKILL.md" }, { message: "missing" }), call),
        false,
      ),
    ).toBe(false);
  }),
);

it.effect(
  "Grok grades completed skill resolution followed by use_tool in both supported streams",
  Effect.fnUntraced(function* () {
    const skill = { type: "tool_call", toolCallId: "s", toolName: "skill", rawInput: { skill: "composio" } };
    const loaded = { type: "tool_call_update", toolCallId: "s", status: "completed", rawOutput: { success: true } };
    const call = {
      type: "tool_call",
      toolCallId: "m",
      toolName: "use_tool",
      rawInput: { tool_name: "composio__search" },
    };

    expect(yield* accepts(grok, "no-cli", stream(skill, loaded, call), false)).toBe(true);
    expect(yield* accepts(grok, "no-cli", stream(skill, { ...loaded, status: "failed" }, call), false)).toBe(false);
    expect(yield* accepts(grok, "no-cli", stream(skill, loaded, { ...call, toolName: "search_tool" }), false)).toBe(
      false,
    );

    const message = (id: string, name: string, input: object) => ({
      type: "assistant",
      message: { content: [{ type: "tool_use", id, name, input }] },
    });

    const read = message("r", "read_file", { path: "/p/skills/composio/SKILL.md" });
    const result = { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "r", is_error: false }] } };

    expect(
      yield* accepts(
        grok,
        "no-cli",
        stream(read, result, message("c", "use_tool", { tool_name: "composio__list" })),
        false,
      ),
    ).toBe(true);
  }),
);
