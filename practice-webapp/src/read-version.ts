import { request } from "./http";
import { invalidateReads, readEpoch } from "./read-cache";

type Version = { content: string; learning: string; recitation?: string };
let known: Version | undefined;
let pending: Promise<void> | undefined;
let checkedAt = -Infinity;

/** Focus checks a tiny version token; it never discards an unchanged page. */
export function checkReadVersion(): Promise<void> {
  if (pending) return pending;
  if (Date.now() - checkedAt < 30_000 || globalThis.navigator?.onLine === false)
    return Promise.resolve();
  checkedAt = Date.now();
  const epoch = readEpoch();
  pending = request<Version>("/read-version", { cache: "no-store" })
    .then((version) => {
      if (readEpoch() !== epoch) {
        checkedAt = -Infinity;
        return;
      }
      if (
        typeof version.content !== "string" ||
        typeof version.learning !== "string"
      )
        return;
      if (known && known.content !== version.content)
        invalidateReads(false, "content");
      else if (known && known.learning !== version.learning)
        invalidateReads(false, "learning");
      else if (known && known.recitation !== version.recitation)
        invalidateReads(false, "recitation");
      known = version;
    })
    .catch(() => {
      /* Offline pages remain usable; the next check can retry. */
    })
    .finally(() => {
      pending = undefined;
    });
  return pending;
}

if (typeof window !== "undefined") {
  for (const event of ["focus", "pageshow", "online"])
    window.addEventListener(event, () => {
      void checkReadVersion();
    });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void checkReadVersion();
  });
}
