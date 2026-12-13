type CacheEntry<T> = {
  stamp: string;
  cachedAt: number;
  maxAgeMs?: number;
  value: T;
};

const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
const MAX_STAMPED_CACHE_ENTRIES = 400;

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

function flightKey(key: string, stamp: string): string {
  return `${key}::${stamp}`;
}

function entryFresh(entry: CacheEntry<unknown>, maxAgeMs?: number): boolean {
  if (maxAgeMs == null) return true;
  return Date.now() - entry.cachedAt <= maxAgeMs;
}

function pruneStampedCache(): void {
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (entry.maxAgeMs != null && now - entry.cachedAt > entry.maxAgeMs) {
      cache.delete(key);
    }
  }
  if (cache.size <= MAX_STAMPED_CACHE_ENTRIES) return;
  const oldest = [...cache.entries()].sort(
    (left, right) => left[1].cachedAt - right[1].cachedAt,
  );
  const drop = cache.size - MAX_STAMPED_CACHE_ENTRIES;
  for (let index = 0; index < drop; index += 1) {
    const key = oldest[index]?.[0];
    if (key) cache.delete(key);
  }
}

/**
 * Process cache that reloads when the source stamp changes or maxAgeMs passes.
 * A stamp read is the invalidation check, so Studio writes refresh the next call.
 * maxAgeMs is the safety expire if a write path misses the stamp.
 */
export async function readStampedCache<T>(input: {
  key: string;
  stamp: () => Promise<string>;
  load: () => Promise<T>;
  maxAgeMs?: number;
}): Promise<T> {
  const key = input.key.trim();
  if (!key) return input.load();

  let stamp: string;
  try {
    stamp = await input.stamp();
  } catch {
    return input.load();
  }

  const hit = cache.get(key);
  if (hit && hit.stamp === stamp && entryFresh(hit, input.maxAgeMs)) {
    return cloneValue(hit.value as T);
  }
  if (hit) cache.delete(key);

  const pendingKey = flightKey(key, stamp);
  const pending = inflight.get(pendingKey);
  if (pending) return cloneValue((await pending) as T);

  const load = input
    .load()
    .then((value) => {
      cache.set(key, {
        stamp,
        cachedAt: Date.now(),
        maxAgeMs: input.maxAgeMs,
        value,
      });
      pruneStampedCache();
      return value;
    })
    .finally(() => {
      inflight.delete(pendingKey);
    });

  inflight.set(pendingKey, load);
  return cloneValue(await load);
}
