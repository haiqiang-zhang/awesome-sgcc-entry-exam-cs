import { readingCache } from "./read-cache";

const logoutKey = "sgcc-site-logout";
let leaving = false;
let offlineAllowed: boolean | undefined;
export const canReadOffline = () =>
  import.meta.env?.MODE === "native" || offlineAllowed === true;

// Earlier releases cached API responses and practice snapshots on every site.
// Remove only those read copies, preserving preferences and unsynced drafts.
async function clearReadingCaches() {
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => /^sgcc-(reading|figures)-/.test(key))
        .map((key) => caches.delete(key)),
    );
  } catch {
    // CacheStorage can be unavailable in private browsing.
  }
}

export function goToSiteLogin(expired = false, notify = true) {
  if (leaving) return;
  leaving = true;
  offlineAllowed = false;
  readingCache.clear();
  if (notify) {
    try {
      localStorage.setItem(logoutKey, String(Date.now()));
    } catch {
      // Other tabs will revalidate their session when they regain focus.
    }
  }
  const hash = expired && location.hash.startsWith("#/") ? location.hash : "";
  void clearReadingCaches();
  location.replace("/api/auth/sign-in" + hash);
}

export function checkSiteResponse(response: Response) {
  if (typeof window === "undefined" || import.meta.env?.MODE === "native")
    return;
  if (
    response.status === 401 &&
    response.headers.get("X-SGCC-Login-Required") === "1"
  ) {
    goToSiteLogin(true);
  } else if (response.ok && offlineAllowed === undefined) {
    offlineAllowed = response.headers.get("X-SGCC-Offline") === "1";
    if (!offlineAllowed) void clearReadingCaches();
  }
}

if (typeof window !== "undefined" && import.meta.env?.MODE !== "native") {
  window.addEventListener("storage", (event) => {
    if (event.key === logoutKey) goToSiteLogin(false, false);
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && !canReadOffline()) location.reload();
  });
}
