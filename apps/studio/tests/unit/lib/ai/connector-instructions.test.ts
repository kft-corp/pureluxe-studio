import { describe, expect, it } from "vitest";
import { TEAM_MCP_TOOL_DESCRIPTIONS } from "../../../../../../packages/ai/src/mcp/team-connector-descriptions";
import {
  TEAM_MCP_ALLOWED_TOOLS,
  listTeamMcpTools,
} from "../../../../../../packages/ai/src/mcp/team-connector-tools";
import {
  ADVISOR_SKILL_INSTRUCTIONS,
  ADVISOR_SKILL_RULES,
} from "../../../../../../packages/ai/src/skills/advisor-skill";

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const tools = listTeamMcpTools();

describe("connector instructions", () => {
  it("stay short enough for Claude to follow", () => {
    expect(words(ADVISOR_SKILL_RULES)).toBeLessThan(4000);
    expect(words(ADVISOR_SKILL_INSTRUCTIONS)).toBeLessThan(200);
    expect(words(tools.map((tool) => tool.description).join(" "))).toBeLessThan(4000);
    for (const tool of tools) expect(words(tool.description), tool.name).toBeLessThan(350);
  });

  it("describe every tool, and no tool that is gone", () => {
    const names = new Set<string>(TEAM_MCP_ALLOWED_TOOLS);
    expect(tools.map((tool) => tool.name).sort()).toEqual([...names].sort());
    for (const name of Object.keys(TEAM_MCP_TOOL_DESCRIPTIONS)) expect(names.has(name)).toBe(true);
    const text = [ADVISOR_SKILL_RULES, ...tools.map((tool) => tool.description)].join(" ");
    const mentioned = text.match(
      /\b(?:client|history|place|trip|rates|quote|booking)_(?:search|get|list|find|create|open|propose|set|shift|undo|remove|shop|explain|price|save|restore|send|record|add|edit|preview)(?:_[a-z]+)*\b/g,
    );
    const fields = new Set(["client_price"]);
    for (const name of new Set(mentioned)) if (!fields.has(name)) expect(names.has(name), name).toBe(true);
  });

  it.each([
    ["never put our cost in front of the client", "The client reads every word"],
    ["a passed cancellation date never stops a rate", "never drop a room or refuse a rate for it"],
    ["book first, then record", "the hotel is booked first and recorded after"],
    ["never assume rooms or ages", "Never assume the number of rooms or an age"],
    ["a timeout is not sold out", "Never call a timeout"],
    ["the rate ID decides the rate", "That alone decides the rate"],
    ["Studio makes no PDF", "Studio makes no PDF"],
    ["switched-off live rates", "live rates are switched off for that hotel"],
    ["private notes", "internal_notes, date of birth, and medication"],
    ["trips need a yes first", "only after they say yes"],
  ])("keep the rule: %s", (_rule, wording) => {
    expect(ADVISOR_SKILL_RULES).toContain(wording);
  });
});
