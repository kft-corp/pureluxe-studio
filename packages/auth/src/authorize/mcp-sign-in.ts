import {
  findActiveStudioRoleBySlug,
  findTeamMemberByEmail,
  findTeamMemberById,
  touchTeamMemberLastLogin,
  type TeamMember,
} from "@pureluxe/db";
import { AppError, canUseTeamMcp, mcpMessages } from "@pureluxe/shared";

import { accountInactiveError } from "../errors";
import type { GoogleProfile } from "../oauth";
import {
  readCachedMcpMember,
  writeCachedMcpMember,
} from "./mcp-member-cache";
import { listMcpPermissionSlugsByRole } from "./mcp-permission-cache";

function mcpAccessDeniedError(): AppError {
  return new AppError({
    userMessage: mcpMessages.error.forbidden,
    code: "mcp.access_denied",
    status: 403,
  });
}

export type McpSignInResult = {
  member: TeamMember;
  permissions: string[];
};

export type McpTeamMember = {
  member: TeamMember;
  permissions: string[];
};

/**
 * Gate team MCP sign-in: existing active Studio member whose role
 * currently has team_mcp.read. Invites stay on Studio.
 */
export async function authorizeMcpTeamSignIn(
  profile: GoogleProfile,
): Promise<McpSignInResult> {
  const email = profile.email.trim().toLowerCase();
  const member = await findTeamMemberByEmail(email);

  if (!member) {
    throw mcpAccessDeniedError();
  }

  return authorizeMcpTeamMember(member);
}

async function assertTeamMcpMember(
  member: TeamMember,
  options?: { refreshPermissions?: boolean },
): Promise<string[]> {
  if (!member.active) {
    throw accountInactiveError();
  }

  const role = await findActiveStudioRoleBySlug(member.role);
  if (!role) {
    throw mcpAccessDeniedError();
  }

  const permissions = await listMcpPermissionSlugsByRole(member.role, {
    refresh: options?.refreshPermissions === true,
  });
  if (!canUseTeamMcp(permissions)) {
    throw mcpAccessDeniedError();
  }

  return permissions;
}

/** Re-check a mapped Studio member after Google sign-in, then stamp last login. */
export async function authorizeMcpTeamMember(
  member: TeamMember,
): Promise<McpSignInResult> {
  const permissions = await assertTeamMcpMember(member, {
    refreshPermissions: true,
  });
  await touchTeamMemberLastLogin(member.id);
  return { member, permissions };
}

/** Load and re-check the Studio member named by a connector token. */
export async function loadMcpTeamMemberById(
  memberId: string,
): Promise<McpTeamMember> {
  const cached = await readCachedMcpMember(memberId);
  if (cached) {
    const permissions = await assertTeamMcpMember(cached.member);
    return { member: cached.member, permissions };
  }

  const member = await findTeamMemberById(memberId);
  if (!member) {
    throw mcpAccessDeniedError();
  }

  const permissions = await assertTeamMcpMember(member);
  await writeCachedMcpMember(member, permissions);
  return { member, permissions };
}
