import { useEffect, useRef, useState } from "react";
import type { QuestionDetail } from "../../shared/types";
import { cleanExplanation } from "../../shared/explanation";
import { api } from "../api";
import { onReadInvalidation } from "../read-cache";

type Entry = {
  epoch: string;
  latest: QuestionDetail;
  historical?: QuestionDetail;
  historicalRequest?: string;
};

/** Keep question content mounted through checkpoints and grading. Only a new
 * question, explicit reload or a different historical revision needs a read. */
export function usePracticeQuestion(
  id: string,
  historicalRevision: string | undefined,
  generation: number,
  initial?: QuestionDetail,
  discardPrevious = false,
  nextQuestionId?: string,
) {
  const entries = useRef(new Map<string, Entry>());
  const currentId = useRef(id);
  const previousId = useRef(id);
  currentId.current = id;
  useEffect(() => {
    if (discardPrevious && previousId.current !== id)
      entries.current.delete(previousId.current);
    previousId.current = id;
  }, [id, discardPrevious]);
  const seeded = useRef(false);
  if (!seeded.current) {
    seeded.current = true;
    if (initial?.id === id)
      entries.current.set(id, { epoch: `${generation}:0`, latest: initial });
  }
  const [revision, setRevision] = useState(0);
  const [, render] = useState(0);
  const [failure, setFailure] = useState({ key: "", message: "" });
  const epoch = `${generation}:${revision}`;
  const upcoming = useRef<{
    id: string;
    timer: ReturnType<typeof setTimeout>;
    detail?: Promise<QuestionDetail | undefined>;
    startedAt?: number;
  }>(undefined);
  useEffect(() => {
    if (!nextQuestionId || navigator.onLine === false) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const slot = upcoming.current;
      if (!slot || slot.id !== nextQuestionId || document.hidden) return;
      slot.startedAt = Date.now();
      slot.detail = api.question(nextQuestionId, controller.signal).catch(() => undefined);
    }, 450);
    upcoming.current = { id: nextQuestionId, timer };
    const clear = () => {
      clearTimeout(timer);
      controller.abort();
      upcoming.current = undefined;
    };
    const unsubscribe = onReadInvalidation((domain) => {
      if (["learning", "content", "all"].includes(domain)) clear();
    });
    return () => { unsubscribe(); clear(); };
  }, [nextQuestionId, epoch]);
  const key = `${id}:${historicalRevision ?? "latest"}:${epoch}`;
  const stored = entries.current.get(id);
  const entry = stored?.epoch === epoch ? stored : undefined;
  const data =
    !historicalRevision || entry?.latest.revision === historicalRevision
      ? entry?.latest
      : entry?.historical?.revision === historicalRevision ||
          entry?.historicalRequest === historicalRevision
        ? entry.historical
        : undefined;

  const remember = (value: Entry, requestedId = value.latest.id) => {
    entries.current.delete(value.latest.id);
    entries.current.set(value.latest.id, value);
    // A legacy URL can resolve to the canonical question. Keep its lookup key
    // only inside this transient cache; returned content has the current ID.
    if (requestedId !== value.latest.id)
      entries.current.set(requestedId, value);
    // This is a handoff buffer, not an ever-growing or persistent question cache.
    while (entries.current.size > 2) {
      const oldest = [...entries.current.keys()].find(
        (key) => key !== currentId.current,
      )!;
      entries.current.delete(oldest);
    }
  };

  useEffect(() => {
    if (!id || data) return;
    let active = true;
    const controller = new AbortController();
    const load = async () => {
      const latest =
        entry?.latest ?? (await api.question(id, controller.signal));
      let historical: QuestionDetail | undefined;
      if (historicalRevision && latest.revision !== historicalRevision) {
        const snapshot = await api.questionRevision(
          id,
          historicalRevision,
          controller.signal,
        );
        historical = {
          ...latest,
          ...snapshot.question,
          explanation: cleanExplanation(snapshot.question.explanation),
          revision: snapshot.revision,
        };
      }
      if (!active) return;
      remember(
        { epoch, latest, historical, historicalRequest: historicalRevision },
        id,
      );
      if (latest.id !== id) {
        const [route, query = ""] = window.location.hash.split("?");
        const parameters = new URLSearchParams(query);
        if (parameters.get("id") === id) {
          parameters.set("id", latest.id);
          history.replaceState(null, "", `${route}?${parameters}`);
          window.dispatchEvent(new HashChangeEvent("hashchange"));
        }
      }
      render((value) => value + 1);
    };
    void load().catch((reason: Error) => {
      if (active) setFailure({ key, message: reason.message });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [key]);

  return {
    data,
    showingOlderRevision: !!data && !!entry && data.revision !== entry.latest.revision,
    loading: !!id && !data && failure.key !== key,
    error: failure.key === key ? failure.message : "",
    reload: () => setRevision((value) => value + 1),
    accept: (latest: QuestionDetail) => {
      remember({ epoch, latest }, id);
      render((value) => value + 1);
    },
    // Read the destination while the current card stays visible. The next render
    // can switch directly to it after the round checkpoint is acknowledged.
    prepare: async (questionId: string) => {
      const slot = upcoming.current;
      let prefetched: QuestionDetail | undefined;
      if (slot?.id === questionId) {
        clearTimeout(slot.timer);
        if (slot.startedAt && Date.now() - slot.startedAt < 30_000) prefetched = await slot.detail;
      }
      const latest = (upcoming.current === slot && prefetched) || await api.question(questionId);
      // A retry may load a newer edition while old feedback is still on screen.
      // Keep that exact snapshot until the round switches back to answering.
      remember(
        {
          epoch,
          latest,
          historical: questionId === id ? data : undefined,
          historicalRequest: questionId === id ? historicalRevision : undefined,
        },
        questionId,
      );
      return latest;
    },
  };
}
