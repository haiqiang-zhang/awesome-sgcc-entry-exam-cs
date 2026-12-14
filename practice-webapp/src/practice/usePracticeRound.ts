import { canReadOffline } from "../site-session";
import { useEffect, useRef, useState } from "react";
import type {
  PracticeActivity,
  PracticeRound,
  PracticeRoundCheckpoint,
  PracticeRoundDraft,
  PracticeRoundDraftIdentity,
  PracticeRoundProgress,
} from "../../shared/practice-round";
import {
  forgetPracticeRound,
  isRoundDeleted,
  onPracticeRoundDeleted,
} from "./round-deletion";
import { api, ApiError, requestId } from "../api";
import { onReadInvalidation } from "../read-cache";
import { CreatedRoundHandoff, createRoundSnapshotCache } from "./round-loading";
import { normalizePracticeStart, practiceEntry } from "./entry";

const createdRound = new CreatedRoundHandoff();
let snapshots: ReturnType<typeof createRoundSnapshotCache> | undefined;
function snapshotCache() {
  if (!canReadOffline()) return undefined;
  try {
    if (!snapshots && "caches" in globalThis)
      snapshots = createRoundSnapshotCache(
        caches,
        location.origin,
        isRoundDeleted,
      );
  } catch {
    // Some browsers expose CacheStorage but deny access in private contexts.
  }
  return snapshots;
}

const backupKey = (id: string) => `sgcc-practice-draft:${id}`;
type DraftBackup = PracticeRoundDraftIdentity & { version: number };
function validDraft(value: unknown): value is PracticeRoundDraft {
  if (!value || typeof value !== "object") return false;
  const d = value as PracticeRoundDraft;
  return (
    Array.isArray(d.selected) &&
    d.selected.every((v) => typeof v === "string") &&
    (d.note === null || typeof d.note === "string") &&
    (d.questionRevision === null || typeof d.questionRevision === "string") &&
    typeof d.requestId === "string" &&
    Number.isSafeInteger(d.elapsedMs) &&
    d.elapsedMs >= 0 &&
    ["answer", "feedback"].includes(d.phase)
  );
}
function matchesSavedCheckpoint(
  current: PracticeRound["current"],
  sent: PracticeRoundDraft,
): boolean {
  // Older clients used the displayed grading revision and a fresh request ID.
  // The server keeps the submitted identity when it acknowledges those notes.
  const regradedFeedback =
    current.phase === "feedback" &&
    sent.questionRevision !== current.questionRevision &&
    sent.questionRevision === current.attempt?.gradingRevision;
  const originalIdentity =
    current.questionRevision === sent.questionRevision &&
    current.requestId === sent.requestId;
  return (
    current.phase === sent.phase &&
    (originalIdentity || regradedFeedback) &&
    JSON.stringify([...current.selected].sort()) ===
      JSON.stringify([...sent.selected].sort()) &&
    current.note === sent.note &&
    current.elapsedMs === sent.elapsedMs
  );
}
// Feedback may display a revised grading key. Its checkpoint still belongs
// to the original submission; only the note and elapsed time are editable.
function feedbackDraft(
  current: PracticeRoundDraft,
  draft: PracticeRoundDraft,
): PracticeRoundDraft {
  return {
    selected: current.selected,
    questionRevision: current.questionRevision,
    requestId: current.requestId,
    phase: "feedback",
    note: draft.note,
    elapsedMs: draft.elapsedMs,
  };
}
function readBackup(id: string): DraftBackup | null {
  try {
    const value = JSON.parse(localStorage.getItem(backupKey(id)) || "null");
    if (
      !value ||
      !Number.isSafeInteger(value.version) ||
      typeof value.questionId !== "string" ||
      !validDraft(value.draft)
    )
      return null;
    if (
      value.inFlight &&
      (!Number.isSafeInteger(value.inFlight.version) ||
        !validDraft(value.inFlight.draft))
    )
      return null;
    return value;
  } catch {
    return null;
  }
}
function writeBackup(id: string, backup: DraftBackup | null) {
  try {
    if (backup) localStorage.setItem(backupKey(id), JSON.stringify(backup));
    else localStorage.removeItem(backupKey(id));
  } catch {
    /* SQLite remains authoritative when storage is unavailable. */
  }
}
function replaceRoundRoute(round: PracticeRound) {
  const parameters = new URLSearchParams({
    round: round.id,
    ...(round.parameters.bank ? { bank: round.parameters.bank } : {}),
  });
  const hash = `#/practice?${parameters}`;
  if (window.location.hash === hash) return;
  history.replaceState(null, "", hash);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}
export function usePracticeRound(params: URLSearchParams, enabled: boolean) {
  enabled = enabled && practiceEntry(params) !== "question";
  const [round, setRound] = useState<PracticeRound>();
  const [deleted, setDeleted] = useState(false);
  const deletedRef = useRef(false);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState("");
  const [draftNotice, setDraftNotice] = useState("");
  const [revision, reload] = useState(0);
  const [generation, setGeneration] = useState(0);
  const current = useRef<PracticeRound | undefined>(undefined);
  const staged = useRef<DraftBackup | null>(null);
  const serial = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const nonce = useRef(params.get("start") || requestId());
  const handoffOwner = useRef({});
  const invalidateDeleted = () => {
    deletedRef.current = true;
    clearTimeout(timer.current);
    staged.current = null;
    current.current = undefined;
    serial.current++;
    setDeleted(true);
    setRound(undefined);
    setLoading(false);
    setError("");
  };
  useEffect(
    () =>
      enabled
        ? onPracticeRoundDeleted((id) => {
            if (id === (current.current?.id ?? params.get("round")))
              invalidateDeleted();
          })
        : undefined,
    [enabled, params.get("round")],
  );
  const publish = async (
    value: PracticeRound | PracticeRoundProgress,
    persist = true,
  ) => {
    if (deletedRef.current || isRoundDeleted(value.id)) {
      invalidateDeleted();
      return;
    }
    const previous = current.current;
    let next: PracticeRound | undefined;
    if ("ids" in value) next = value;
    else if (previous) {
      if (
        value.total !== previous.ids.length ||
        previous.ids[value.currentIndex] !== value.current.questionId
      ) {
        // Availability may change after a bank update. Reconcile the original queue;
        // never use a newly indexed cursor against the older IDs or select replacement questions.
        next = await api.round(value.id);
        if (next.version < value.version)
          throw new Error("练习队列已更新，请重新载入这一轮后继续。");
      } else next = { ...previous, ...value };
    }
    if (deletedRef.current || isRoundDeleted(value.id)) {
      invalidateDeleted();
      return;
    }
    if (next) {
      current.current = next;
      setRound(next);
      // Persist only the acknowledged server value, never a staged device draft.
      // This runs independently of rendering and does not issue a network request.
      if (persist) void snapshotCache()?.store(next);
    }
  };
  const accept = async (value: PracticeRoundProgress) => {
    clearTimeout(timer.current);
    staged.current = null;
    serial.current++;
    writeBackup(value.id, null);
    await publish(value);
    setError("");
  };
  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const next = chain.current.catch(() => {}).then(operation);
    chain.current = next;
    return next;
  };
  const checkpoint = async (
    value: PracticeRound,
    change: Pick<PracticeRoundCheckpoint, "draft" | "moveTo" | "retry" | "reviewed">,
    keepalive = false,
  ): Promise<PracticeRoundProgress> => {
    const questionId = value.current.questionId;
    const { draft, moveTo, retry, reviewed } = change;
    const send = (version: number) => {
      const pending = staged.current;
      if (draft && pending && pending.inFlight?.version !== version) {
        pending.version = version;
        pending.inFlight = { version, draft };
        writeBackup(value.id, pending);
      }
      return api.checkpointRound(value.id, { version, questionId, ...change }, keepalive);
    };
    try {
      return await send(value.version);
    } catch (reason) {
      if (keepalive || navigator.onLine === false ||
          (reason instanceof ApiError && reason.status !== 409 && reason.status < 500))
        throw reason;
      // Resume always reaches the server. A PWA's cached GET cannot confirm a write.
      const fresh = await api.resumeRound(value.id);
      if (fresh.version <= value.version || deletedRef.current) throw reason;
      if (moveTo && fresh.current.questionId === moveTo &&
          (!reviewed || fresh.reviewedIndices.includes(fresh.ids.indexOf(questionId))))
        return fresh;
      if (fresh.current.questionId !== questionId) throw reason;
      if (draft && matchesSavedCheckpoint(fresh.current, draft)) return fresh;
      if (retry && value.current.phase === "feedback" &&
          fresh.current.phase === "answer" && !fresh.current.selected.length &&
          fresh.current.requestId !== value.current.requestId &&
          fresh.current.attempt?.id === value.current.attempt?.id) return fresh;
      if (reviewed && !moveTo && fresh.reviewedIndices.includes(fresh.currentIndex)) return fresh;

      // A newer local edit may have arrived while a previous save lost its reply.
      // Rebase only on that acknowledged write or on an unchanged source item.
      const previousSave = staged.current?.inFlight;
      const ownSave = previousSave && fresh.version === previousSave.version + 1 &&
        matchesSavedCheckpoint(fresh.current, previousSave.draft);
      if (!ownSave && !matchesSavedCheckpoint(fresh.current, value.current)) throw reason;
      return send(fresh.version);
    }
  };
  const save = async (keepalive = false) => {
    const value = current.current,
      pending = staged.current;
    if (deletedRef.current || (value && isRoundDeleted(value.id))) {
      invalidateDeleted();
      return undefined;
    }
    if (!value || !pending) return value;
    if (pending.questionId !== value.current.questionId)
      throw new Error("当前题目已改变，请重新载入练习。");
    const savingSerial = serial.current;
    const progress = await checkpoint(value, { draft: pending.draft }, keepalive);
    await publish(progress);
    if (serial.current === savingSerial) {
      staged.current = null;
      writeBackup(value.id, null);
    } else if (staged.current) {
      staged.current.version = current.current?.version ?? progress.version;
      delete staged.current.inFlight;
      writeBackup(value.id, staged.current);
    }
    setError("");
    return current.current;
  };
  const failure = (reason: unknown) => {
    if (reason instanceof ApiError && [404, 410].includes(reason.status)) {
      const id = current.current?.id ?? params.get("round");
      invalidateDeleted();
      if (id) void forgetPracticeRound(id);
      return;
    }
    if (deletedRef.current) return;
    setError(
      (reason as Error).message +
        (staged.current ? " 草稿保留在此设备，尚未同步。" : ""),
    );
  };
  const stage = (draft: PracticeRoundDraft) => {
    const value = current.current;
    if (
      deletedRef.current ||
      !value ||
      !value.current.questionId ||
      isRoundDeleted(value.id)
    )
      return;
    const old = staged.current?.draft ?? value.current;
    setDraftNotice("");
    if (value.current.phase === "feedback") {
      draft = feedbackDraft(value.current, draft);
    } else if (
      JSON.stringify(old.selected) !== JSON.stringify(draft.selected) ||
      old.questionRevision !== draft.questionRevision
    )
      draft = { ...draft, requestId: requestId() };
    else draft = { ...draft, requestId: old.requestId };
    staged.current = {
      version: value.version,
      questionId: value.current.questionId,
      draft,
      ...(staged.current?.inFlight
        ? { inFlight: staged.current.inFlight }
        : {}),
    };
    serial.current++;
    writeBackup(value.id, staged.current);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void enqueue(() => save()).catch(failure);
    }, 450);
  };
  useEffect(() => {
    if (!enabled || deletedRef.current) return;
    if (params.get("round") && isRoundDeleted(params.get("round")!)) {
      invalidateDeleted();
      return;
    }
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setDraftNotice("");
    const load = async () => {
      const id = params.get("round");
      let value: PracticeRound;
      if (id) {
        const transferred =
          revision === 0
            ? createdRound.claim(id, handoffOwner.current)
            : undefined;
        value =
          transferred ??
          (navigator.onLine === false
            ? ((await snapshotCache()?.read(id)) ??
              (await api.round(id, controller.signal)))
            : await api.resumeRound(id, controller.signal));
      } else {
        const startScope = normalizePracticeStart(Object.fromEntries(params));
        const parameters = Object.fromEntries(
          Object.entries(startScope).filter(
            ([key]) =>
              !["start", "round", "source", "activity", "intent", "continueRecitation"].includes(key),
          ),
        );
        const withNonce = new URLSearchParams(params);
        withNonce.set("start", nonce.current);
        history.replaceState(null, "", `#/practice?${withNonce}`);
        value = await api.startRound(
          {
            source: startScope.source || "filtered",
            activity: (startScope.activity || "practice") as PracticeActivity,
            parameters,
            ...(startScope.continueRecitation === "true" ? { continueRecitation: true } : {}),
            requestId: nonce.current,
          },
          controller.signal,
        );
        if (active) {
          createdRound.stage(value);
          replaceRoundRoute(value);
        }
      }
      if (!active) return;
      if (navigator.onLine !== false) void snapshotCache()?.store(value);
      if (id) replaceRoundRoute(value);
      staged.current = null;
      serial.current++;
      current.current = value;
      let backup = readBackup(value.id);
      if (backup && navigator.onLine !== false) {
        try {
          const { version: backupVersion, ...identity } = backup;
          const canonical = await api.canonicalRoundDraft(
            value.id,
            identity,
            controller.signal,
          );
          backup = { ...canonical, version: backupVersion };
          // Persist the mapped copy before attempting recovery. The original
          // answer, request token, elapsed time and version remain unchanged.
          writeBackup(value.id, backup);
        } catch (reason) {
          if (controller.signal.aborted) throw reason;
          // Keep the device draft if identity resolution is temporarily offline.
        }
      }
      if (!active) return;
      if (
        backup &&
        (backup.version === value.version ||
          (backup.inFlight &&
            value.version === backup.inFlight.version + 1 &&
            matchesSavedCheckpoint(value.current, backup.inFlight.draft))) &&
        backup.questionId === value.current.questionId &&
        backup.draft.phase === value.current.phase
      ) {
        const draft =
          value.current.phase === "feedback"
            ? feedbackDraft(value.current, backup.draft)
            : backup.draft;
        value = { ...value, current: { ...value.current, ...draft } };
        staged.current = {
          ...backup,
          draft,
          version: value.version,
          inFlight: undefined,
        };
        writeBackup(value.id, staged.current);
        if (navigator.onLine !== false)
          timer.current = setTimeout(
            () => void enqueue(() => save()).catch(failure),
            450,
          );
      } else if (backup) {
        // Server feedback/progress wins over an older device snapshot. Never overwrite it.
        if (
          value.current.phase === "feedback" &&
          backup.questionId === value.current.questionId &&
          backup.draft.requestId === value.current.requestId &&
          backup.draft.note === value.current.note
        )
          writeBackup(value.id, null);
        else setDraftNotice("已载入最新进度，可以继续练习。此设备上的旧草稿未应用。");
      }
      await publish(value, false);
      setGeneration((value) => value + 1);
    };
    void load()
      .catch((reason) => {
        if (active) failure(reason);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer.current);
    };
  }, [enabled, params.get("round"), revision]);
  useEffect(() => {
    if (!enabled || round?.activity !== "recitation") return;
    const id = round.id;
    let controller: AbortController | undefined;
    let scheduled: ReturnType<typeof setTimeout>;
    // Refresh only the global overlay. Another tab can answer a shared question
    // without changing this round's cursor, version or local draft.
    const refresh = () => {
      if (document.hidden || !navigator.onLine) return;
      controller?.abort();
      clearTimeout(scheduled);
      scheduled = setTimeout(async () => {
        const request = new AbortController();
        controller = request;
        try {
          const fresh = await api.round(id, request.signal);
          const value = current.current;
          if (request.signal.aborted || value?.id !== id || value.version > fresh.version ||
              value.ids.length !== fresh.ids.length || value.ids.some((qid, i) => qid !== fresh.ids[i])) return;
          const updated = { ...value, disclosedIndices: fresh.disclosedIndices, practicedIndices: fresh.practicedIndices };
          current.current = updated;
          setRound(updated);
          void snapshotCache()?.store(fresh);
        } catch {
          // Keep the last acknowledged progress offline.
        }
      }, 80);
    };
    const unsubscribe = onReadInvalidation((domain, committed, external) => {
      if (external && committed && ["learning", "recitation", "all"].includes(domain)) refresh();
    });
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(scheduled);
      controller?.abort();
      unsubscribe();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, round?.id, round?.activity]);
  useEffect(() => {
    if (!enabled) return;
    const leave = () => {
      if (staged.current) void enqueue(() => save(true)).catch(() => {});
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [enabled]);
  return {
    round,
    deleted,
    handleDeleted: async () => {
      const id = current.current?.id ?? params.get("round");
      invalidateDeleted();
      if (id) await forgetPracticeRound(id);
    },
    loading,
    generation,
    saveFavorite: (questionId: string, favorite: boolean) =>
      enqueue(async () => {
        const saved = await api.state(questionId, { favorite });
        const value = current.current;
        const index = value?.ids.indexOf(questionId) ?? -1;
        if (value && index >= 0) {
          const favorites = new Set(value.favoriteIndices);
          if (saved.favorite) favorites.add(index);
          else favorites.delete(index);
          await publish({ ...value, favoriteIndices: [...favorites] });
        }
        return saved;
      }),
    error,
    draftNotice,
    stage,
    accept,
    reload: () => {
      clearTimeout(timer.current);
      void chain.current
        .catch(() => {})
        .then(() => reload((value) => value + 1));
    },
    flush: () => {
      clearTimeout(timer.current);
      return enqueue(() => save()).catch((reason) => {
        failure(reason);
        throw reason;
      });
    },
    move: (questionId: string, retry = false, reviewed = false) => {
      clearTimeout(timer.current);
      return enqueue(async () => {
        await save();
        const value = current.current;
        if (!value || (retry && value.current.questionId !== questionId)) {
          if (retry) throw new Error("当前题目已改变，未重新作答其他题。请回到原题再试。");
          return;
        }
        const progress = await checkpoint(value, {
          ...(questionId !== value.current.questionId
            ? { moveTo: questionId }
            : {}),
          ...(retry ? { retry: true } : {}),
          ...(reviewed ? { reviewed: true } : {}),
        });
        await accept(progress);
      }).catch((reason) => {
        failure(reason);
        throw reason;
      });
    },
  };
}
