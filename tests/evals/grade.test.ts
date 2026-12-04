import { expect, test } from "bun:test";
import { grade, summarize } from "../../evals/grade";

const skill = {type:"assistant",message:{content:[{type:"tool_use",id:"a",name:"Skill",input:{skill:"composio:composio"}}]}};
const loaded = {type:"user",message:{content:[{type:"tool_result",tool_use_id:"a",is_error:false}]}};
const mcp = {type:"assistant",message:{content:[{type:"tool_use",id:"b",name:"mcp__plugin_composio_composio__search",input:{}}]}};
const stream = (...events: unknown[]) => events.map(e => JSON.stringify(e)).join("\n");
test("CLI evidence is a shim execution and timeout wins", () => {
  expect(grade("claude","cli","",true,false)).toBe(true);
  expect(grade("claude","cli","",true,true)).toBe(false);
});
test("hosted grade requires an actual skill load followed by a Composio call", () => {
  expect(grade("claude","no-cli",stream(skill,loaded,mcp),false,false)).toBe(true);
  for (const events of [[mcp],[mcp,skill,loaded],[skill,mcp],[{type:"result",result:"skill composio mcp"},mcp]]) {
    expect(grade("claude","no-cli",stream(...events),false,false)).toBe(false);
  }
});
test("Pi skills-only grade requires a successful read of the routing skill", () => {
  const read = {type:"tool_execution_start",toolCallId:"a",toolName:"read",args:{path:"/cell/skills/composio/SKILL.md"}};
  expect(grade("pi","no-cli",stream(read,{type:"tool_execution_end",toolCallId:"a",isError:false}),false,false)).toBe(true);
  expect(grade("pi","no-cli",stream(read),false,false)).toBe(false);
});
test("comparison retains denominators and labels identical content", () => {
  expect(summarize([{arm:"ref",hash:"a",passed:1,completed:1},{arm:"working",hash:"b",passed:1,completed:2}])).toContain("unequal completed counts");
  expect(summarize([{arm:"ref",hash:"a",passed:0,completed:1},{arm:"working",hash:"a",passed:1,completed:1}])).toContain("identical");
});

test("Codex grades a completed read under its shell wrapper and only the first MCP attempt", () => {
  const read = {type:"item.completed",item:{type:"command_execution", command:"/bin/zsh -lc \"sed -n '1,200p' '/cell/cache/skills/composio/SKILL.md'\"", aggregated_output:"---\nname: composio\ndescription: Search connected apps\n---\n", exit_code:0}};
  const call = {id:"call-1",type:"mcp_tool_call",server:"composio",tool:"search"};
  const start = {type:"item.started",item:call}, end = {type:"item.completed",item:call};
  expect(grade("codex","no-cli",stream(read,start,end),false,false)).toBe(true);
  expect(grade("codex","no-cli",stream(start,read,end),false,false)).toBe(false);
  expect(grade("codex","no-cli",stream({...read,item:{...read.item,command:"echo cat /cell/skills/composio/SKILL.md"}},start),false,false)).toBe(false);
});

test("Antigravity identifies completed skill reads and the namespaced MCP call", () => {
  const step = (index: number, tool_name:string, parameters:object, error?:object) => ({event:"step_update",step_update:{
    step_index:index,step_type:"tool",state:"DONE",tool_name,tool_info:{parameters,error},
  }});
  const read = step(1,"view_file",{AbsolutePath:"/installed/skills/composio/SKILL.md"});
  const call = step(2,"call_mcp_tool",{ServerName:"composio_composio",ToolName:"search"});
  expect(grade("antigravity","no-cli",stream(read,call),false,false)).toBe(true);
  expect(grade("antigravity","no-cli",stream(read,step(2,"mcp_composio_composio_search",{})),false,false)).toBe(true);
  expect(grade("antigravity","no-cli",stream(read,step(2,"call_mcp_tool",{ServerName:"another",ToolName:"composio"})),false,false)).toBe(false);
  expect(grade("antigravity","no-cli",stream(step(1,"view_file",{AbsolutePath:"/skills/composio/SKILL.md"},{message:"missing"}),call),false,false)).toBe(false);
});

test("Grok grades completed skill resolution followed by use_tool in both supported streams", () => {
  const skill = {type:"tool_call",toolCallId:"s",toolName:"skill",rawInput:{skill:"composio"}};
  const loaded = {type:"tool_call_update",toolCallId:"s",status:"completed",rawOutput:{success:true}};
  const call = {type:"tool_call",toolCallId:"m",toolName:"use_tool",rawInput:{tool_name:"composio__search"}};
  expect(grade("grok","no-cli",stream(skill,loaded,call),false,false)).toBe(true);
  expect(grade("grok","no-cli",stream(skill,{...loaded,status:"failed"},call),false,false)).toBe(false);
  expect(grade("grok","no-cli",stream(skill,loaded,{...call,toolName:"search_tool"}),false,false)).toBe(false);
  const message = (id:string,name:string,input:object) => ({type:"assistant",message:{content:[{type:"tool_use",id,name,input}]}});
  const read = message("r","read_file",{path:"/p/skills/composio/SKILL.md"});
  const result = {type:"user",message:{content:[{type:"tool_result",tool_use_id:"r",is_error:false}]}};
  expect(grade("grok","no-cli",stream(read,result,message("c","use_tool",{tool_name:"composio__list"})),false,false)).toBe(true);
});
