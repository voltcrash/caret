type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

/**
 * Caches resolved values for `ttlMs`, keyed by `scopeKey()` (or one slot per
 * cache when omitted). Only resolved values are stored, so failed reads and
 * in-flight request I/O are never shared across callers.
 */
export function cacheWithTTL<T>(
  ttlMs: number,
  fn: () => Promise<T>,
  scopeKey?: () => object,
): () => Promise<T> {
  const defaultScope = {};
  const entries = new WeakMap<object, CacheEntry<T>>();

  return async () => {
    const key = scopeKey ? scopeKey() : defaultScope;
    const now = Date.now();
    const cached = entries.get(key);
    if (cached !== undefined && cached.expiresAt > now) {
      return cached.value;
    }
    const value = await fn();
    entries.set(key, { value, expiresAt: Date.now() + ttlMs });
    return value;
  };
}
