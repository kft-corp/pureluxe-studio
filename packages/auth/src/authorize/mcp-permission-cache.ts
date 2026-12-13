import {
  CACHE_TTL_ACCESS_MS,
  listPermissionSlugsByRole,
  readRolePermissionStamp,
} from "@pureluxe/db";

type CacheEntry = {
  stamp: string;
  cachedAt: number;
  permissions: string[];
};

const permissionCache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<string[]>>();

function cacheKey(roleSlug: string): string {
  return roleSlug.trim().toLowerCase();
}

async function currentStamp(roleSlug: string): Promise<string | null> {
  try {
    return await readRolePermissionStamp(roleSlug);
  } catch {
    return null;
  }
}

function readFresh(roleSlug: string, stamp: string): string[] | null {
  const entry = permissionCache.get(roleSlug);
  if (!entry) return null;
  if (entry.stamp !== stamp || Date.now() - entry.cachedAt > CACHE_TTL_ACCESS_MS) {
    permissionCache.delete(roleSlug);
    return null;
  }
  return [...entry.permissions];
}

function writeCache(
  roleSlug: string,
  stamp: string,
  permissions: readonly string[],
): string[] {
  const stored = [...permissions];
  permissionCache.set(roleSlug, { stamp, cachedAt: Date.now(), permissions: stored });
  return [...stored];
}

async function loadAndStore(roleSlug: string, stamp: string | null): Promise<string[]> {
  const flightKey = `${roleSlug}::${stamp ?? "live"}`;
  const pending = inflight.get(flightKey);
  if (pending) {
    return [...(await pending)];
  }

  const load = listPermissionSlugsByRole(roleSlug)
    .then((permissions) =>
      stamp ? writeCache(roleSlug, stamp, permissions) : [...permissions],
    )
    .finally(() => {
      inflight.delete(flightKey);
    });

  inflight.set(flightKey, load);
  return [...(await load)];
}

/**
 * Role grants for MCP. Cache hit still revalidates the role/grant stamp.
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

  const stamp = await currentStamp(key);
  if (!options?.refresh && stamp) {
    const cached = readFresh(key, stamp);
    if (cached) {
      return cached;
    }
  }

  return loadAndStore(key, stamp);
}
