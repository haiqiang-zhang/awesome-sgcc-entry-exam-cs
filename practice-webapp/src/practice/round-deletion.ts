const draftKey = (id: string) => `sgcc-practice-draft:${id}`;
const deletedPrefix = "sgcc-practice-deleted:";
const eventName = "sgcc-practice-round-deleted";

export function isRoundDeleted(id: string): boolean {
  try {
    return localStorage.getItem(`${deletedPrefix}${id}`) !== null;
  } catch {
    return false;
  }
}
/** Remove only round caches; cached questions and formal learning records stay available. */
async function purgeRoundCaches(id: string) {
  if (!("caches" in globalThis)) return;
  try {
    for (const name of await caches.keys()) {
      if (!name.startsWith("sgcc-reading-")) continue;
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const path = new URL(request.url).pathname;
        if (
          path === "/api/practice/rounds" ||
          path === "/api/practice/rounds/history" ||
          path === `/api/practice/rounds/${encodeURIComponent(id)}`
        )
          await cache.delete(request);
      }
    }
  } catch {
    /* The local deletion marker still prevents restoring a stale cached round. */
  }
}
export function forgetPracticeRound(id: string) {
  try {
    localStorage.removeItem(draftKey(id));
    localStorage.setItem(`${deletedPrefix}${id}`, String(Date.now()));
    // Reading caches expire after seven days; keep local markers long enough to cover them.
    const threshold = Date.now() - 8 * 24 * 60 * 60 * 1000;
    for (const key of Object.keys(localStorage))
      if (
        key.startsWith(deletedPrefix) &&
        Number(localStorage.getItem(key)) < threshold
      )
        localStorage.removeItem(key);
  } catch {
    /* Server deletion remains authoritative if browser storage is unavailable. */
  }
  window.dispatchEvent(new CustomEvent(eventName, { detail: { id } }));
  return purgeRoundCaches(id);
}
export function onPracticeRoundDeleted(listener: (id: string) => void) {
  const sameWindow = (event: Event) =>
    listener((event as CustomEvent<{ id: string }>).detail.id);
  const anotherWindow = (event: StorageEvent) => {
    if (event.key?.startsWith(deletedPrefix) && event.newValue)
      listener(event.key.slice(deletedPrefix.length));
  };
  window.addEventListener(eventName, sameWindow);
  window.addEventListener("storage", anotherWindow);
  return () => {
    window.removeEventListener(eventName, sameWindow);
    window.removeEventListener("storage", anotherWindow);
  };
}
