/**
 * Lazy loader for full Stringers `cards/<slug>.md` design documents.
 * Keeps the local bundle tiny while letting the editor and Agent pull the
 * full style specification on demand whenever a style is selected or applied.
 */

const cardCache = new Map();

export function clearStringersCardCache() {
  cardCache.clear();
}

export async function loadStringersCardMd(system, { fetchImpl = globalThis.fetch, signal } = {}) {
  const url = system?.cardUrl;
  if (typeof url !== "string" || !url.trim() || typeof fetchImpl !== "function") return null;
  if (cardCache.has(url)) return cardCache.get(url);

  const pending = (async () => {
    try {
      const res = await fetchImpl(url, signal ? { signal } : undefined);
      if (!res?.ok) return null;
      const text = (await res.text()).trim();
      return text || null;
    } catch {
      return null;
    }
  })();

  cardCache.set(url, pending);
  const resolved = await pending;
  if (!resolved) cardCache.delete(url);
  return resolved;
}
