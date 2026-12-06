import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import {
  ADVISOR_SKILL_DESCRIPTION,
  ADVISOR_SKILL_NAME,
  ADVISOR_SKILL_TITLE,
  ADVISOR_SKILL_URI,
  ADVISOR_SKILL_VERSION,
  buildAdvisorSkillPrompt,
} from "@pureluxe/ai";

/** Load the versioned advisor skill as an MCP prompt and resource. */
export function registerTeamMcpSkill(server: McpServer): void {
  const skill = buildAdvisorSkillPrompt();

  server.registerPrompt(
    ADVISOR_SKILL_NAME,
    {
      title: ADVISOR_SKILL_TITLE,
      description: ADVISOR_SKILL_DESCRIPTION,
    },
    async () => ({
      messages: [
        {
          role: "user",
          content: { type: "text", text: skill },
        },
      ],
    }),
  );

  server.registerResource(
    ADVISOR_SKILL_NAME,
    ADVISOR_SKILL_URI,
    {
      title: ADVISOR_SKILL_TITLE,
      description: `${ADVISOR_SKILL_DESCRIPTION} Version ${ADVISOR_SKILL_VERSION}.`,
      mimeType: "text/markdown",
    },
    async () => ({
      contents: [
        {
          uri: ADVISOR_SKILL_URI,
          mimeType: "text/markdown",
          text: skill,
        },
      ],
    }),
  );
}
