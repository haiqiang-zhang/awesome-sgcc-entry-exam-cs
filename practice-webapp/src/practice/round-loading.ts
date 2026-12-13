import type { PracticeRound } from "../../shared/practice-round";

const snapshotCacheName = "sgcc-reading-round-snapshots-v1";
const snapshotLifetime = 7 * 24 * 60 * 60 * 1000;
const snapshotLimit = 8;

/** Transfer a just-created round across the route remount without fetching its
 * queue again. A React StrictMode replay can claim it with the same owner; a
 * later visit or explicit reload must read the server again. */
export class CreatedRoundHandoff {
  private entry?: { round: PracticeRound; createdAt: number; owner?: object };
  constructor(private readonly now = Date.now) {}
  stage(round: PracticeRound) {
    this.entry = { round, createdAt: this.now() };
  }
  claim(id: string, owner: object): PracticeRound | undefined {
    const entry = this.entry;
    if (entry && this.now() - entry.createdAt > 15_000) this.entry = undefined;
    if (
      !this.entry ||
      entry?.round.id !== id ||
      (entry.owner && entry.owner !== owner)
    )
      return undefined;
    entry.owner = owner;
    return entry.round;
  }
}

/** Confirmed read representations only: never store or replay a write request.
 * Keeping eight round snapshots preserves offline resumption without a second
 * network GET after POST start/resume. Draft backups remain independent. */
export function createRoundSnapshotCache(
  storage: CacheStorage,
  origin: string,
  deleted: (id: string) => boolean = () => false,
  now = Date.now,
) {
  let writes: Promise<void> = Promise.resolve();
  const key = (id: string) =>
    new URL(`/api/practice/rounds/${encodeURIComponent(id)}`, origin).href;
  const fresh = (response: Response) => {
    const savedAt = Date.parse(response.headers.get("Date") ?? "");
    return Number.isFinite(savedAt) && now() - savedAt < snapshotLifetime;
  };
  return {
    store(round: PracticeRound): Promise<void> {
      writes = writes
        .catch(() => {})
        .then(async () => {
          if (deleted(round.id)) return;
          const cache = await storage.open(snapshotCacheName);
          const request = key(round.id);
          const response = new Response(JSON.stringify(round), {
            headers: {
              "Content-Type": "application/json",
              Date: new Date(now()).toUTCString(),
            },
          });
          // Refresh insertion order so pruning retains the most recently used rounds.
          await cache.delete(request);
          await cache.put(request, response);
          if (deleted(round.id)) await cache.delete(request);
          const keys = await cache.keys();
          await Promise.all(
            keys.slice(0, -snapshotLimit).map((key) => cache.delete(key)),
          );
        })
        .catch(() => {
          // Cache quotas or private browsing must never delay or fail SQLite saves.
        });
      return writes;
    },
    async read(id: string): Promise<PracticeRound | undefined> {
      try {
        if (deleted(id)) return undefined;
        await writes;
        const cache = await storage.open(snapshotCacheName);
        const response = await cache.match(key(id));
        if (!response) return undefined;
        if (!fresh(response)) {
          await cache.delete(key(id));
          return undefined;
        }
        const round = (await response.json()) as PracticeRound;
        return round.id === id && Array.isArray(round.ids) && !deleted(id)
          ? round
          : undefined;
      } catch {
        return undefined;
      }
    },
  };
}
