import {
  CACHE_TTL_ACCESS_MS,
  readMemberAccessStamp,
  type TeamMember,
} from "@pureluxe/db";

import type { McpTeamMember } from "./mcp-sign-in";

type CacheEntry = {
  role: string;
  stamp: string;
  cachedAt: number;
  value: McpTeamMember;
};

const memberCache = new Map<string, CacheEntry>();

function cloneMember(value: McpTeamMember): McpTeamMember {
  return structuredClone(value);
}

/** Cached connector member. Stamp mismatch means Studio changed access. */
export async function readCachedMcpMember(
  memberId: string,
): Promise<McpTeamMember | null> {
  const hit = memberCache.get(memberId);
  if (!hit) return null;
  if (Date.now() - hit.cachedAt > CACHE_TTL_ACCESS_MS) {
    memberCache.delete(memberId);
    return null;
  }

  let stamp: string;
  try {
    stamp = await readMemberAccessStamp(memberId, hit.role);
  } catch {
    return null;
  }
  if (stamp !== hit.stamp) {
    memberCache.delete(memberId);
    return null;
  }
  return cloneMember(hit.value);
}

/** Store a freshly loaded connector member with its current access stamp. */
export async function writeCachedMcpMember(
  member: TeamMember,
  permissions: readonly string[],
): Promise<void> {
  let stamp: string;
  try {
    stamp = await readMemberAccessStamp(member.id, member.role);
  } catch {
    return;
  }
  memberCache.set(member.id, {
    role: member.role,
    stamp,
    cachedAt: Date.now(),
    value: { member, permissions: [...permissions] },
  });
}
