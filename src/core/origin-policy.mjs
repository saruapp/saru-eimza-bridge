/**
 * İzinli site (origin) listesi. Tarayıcı isteklerinde `Origin` başlığı vardır;
 * listede olmayan origin için Electron tarafı onay penceresi açar. Origin
 * başlığı olmayan istekler (curl/CLI, aynı makinedeki süreçler) serbesttir.
 */
export function normalizeOrigin(value) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'null') return undefined;
  try {
    return new URL(trimmed).origin;
  } catch {
    return undefined;
  }
}

export function createOriginPolicy({ allowed = [] } = {}) {
  const set = new Set(
    (Array.isArray(allowed) ? allowed : [])
      .map(normalizeOrigin)
      .filter(Boolean),
  );
  return {
    isAllowed(origin) {
      const normalized = normalizeOrigin(origin);
      if (!normalized) return true;
      return set.has(normalized);
    },
    allow(origin) {
      const normalized = normalizeOrigin(origin);
      if (normalized) set.add(normalized);
      return [...set];
    },
    remove(origin) {
      const normalized = normalizeOrigin(origin);
      if (normalized) set.delete(normalized);
      return [...set];
    },
    setAll(origins) {
      set.clear();
      for (const origin of Array.isArray(origins) ? origins : []) {
        const normalized = normalizeOrigin(origin);
        if (normalized) set.add(normalized);
      }
      return [...set];
    },
    list() {
      return [...set];
    },
  };
}
