import { useEffect, useRef, useState } from "react";
import type { QuestionNeighbors } from "../../shared/types";
import { api } from "../api";
import { browseFilters } from "./browse-navigation";

/** A bounded, read-only handoff buffer, independent of persisted practice rounds.
 * Keep the current neighbors through grading so a changed filter membership or
 * review rank cannot skip the next question. A new destination reads fresh data. */
export function useQuestionNavigation(
  id: string,
  params: URLSearchParams,
  enabled: boolean,
) {
  const scope = JSON.stringify(browseFilters(params));
  const entries = useRef(new Map<string, QuestionNeighbors>());
  const [, render] = useState(0);
  const [revision, refresh] = useState(0);
  const [failure, setFailure] = useState({ key: "", message: "" });
  const key = `${scope}:${id}:${revision}`;
  const data = enabled ? entries.current.get(key) : undefined;
  const remember = (targetKey: string, value: QuestionNeighbors) => {
    entries.current.delete(targetKey);
    entries.current.set(targetKey, value);
    while (entries.current.size > 3)
      entries.current.delete(entries.current.keys().next().value!);
  };
  useEffect(() => {
    if (!enabled || !id || data) return;
    const controller = new AbortController();
    void api.questionNeighbors(id, JSON.parse(scope), controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        remember(key, value);
        render((n) => n + 1);
      },
      (error: Error) => {
        if (!controller.signal.aborted)
          setFailure({ key, message: error.message });
      },
    );
    return () => controller.abort();
  }, [enabled, key]);
  return {
    data,
    error: enabled && failure.key === key ? failure.message : "",
    loading: enabled && !data && failure.key !== key,
    reload: () => refresh((n) => n + 1),
    prepare: async (targetId: string) => {
      const value = await api.questionNeighbors(targetId, JSON.parse(scope));
      remember(`${scope}:${targetId}:${revision}`, value);
    },
  };
}
