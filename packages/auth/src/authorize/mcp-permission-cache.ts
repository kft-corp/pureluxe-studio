import { listPermissionSlugsByRole } from "@pureluxe/db";

/** Role permission cache TTL for the team connector. */
export const MCP_PERMISSION_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

type CacheEntry = {
  permissions: string[];
  expiresAt: number;
};

const permissionCache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<string[]>>();

function cacheKey(roleSlug: string): string {
  return roleSlug.trim().toLowerCase();
}

function readFresh(roleSlug: string): string[] | null {
  const entry = permissionCache.get(roleSlug);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt <= Date.now()) {
    permissionCache.delete(roleSlug);
    return null;
  }
  return [...entry.permissions];
}

function writeCache(roleSlug: string, permissions: readonly string[]): string[] {
  const stored = [...permissions];
  permissionCache.set(roleSlug, {
    permissions: stored,
    expiresAt: Date.now() + MCP_PERMISSION_CACHE_TTL_MS,
  });
  return [...stored];
}

async function loadAndStore(roleSlug: string): Promise<string[]> {
  const pending = inflight.get(roleSlug);
  if (pending) {
    return [...(await pending)];
  }

  const load = listPermissionSlugsByRole(roleSlug)
    .then((permissions) => writeCache(roleSlug, permissions))
    .finally(() => {
      inflight.delete(roleSlug);
    });

  inflight.set(roleSlug, load);
  return [...(await load)];
}

/**
 * Role grants for MCP. Cache hit skips the DB.
 * Pass refresh=true on login so a new sign-in stores the current grants.
 */
export async function listMcpPermissionSlugsByRole(
  roleSlug: string,
  options?: { refresh?: boolean },
): Promise<string[]> {
  const key = cacheKey(roleSlug);
  if (!key) {
    return [];
  }

  if (!options?.refresh) {
    const cached = readFresh(key);
    if (cached) {
      return cached;
    }
  }

  return loadAndStore(key);
}
