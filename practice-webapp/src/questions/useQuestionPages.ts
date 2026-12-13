import { useCallback, useEffect, useState } from "react";
import type { QuestionSummaryList } from "../../shared/types";
import { api } from "../api";
import { onReadInvalidation } from "../read-cache";
import { checkReadVersion } from "../read-version";
import { QuestionPageCache, pageQuery, type PageParams } from "./page-cache";

const pages = new QuestionPageCache((params, signal) =>
  api.questionSummaries(params, signal),
);
const listeners = new Set<() => void>();
onReadInvalidation((domain, refresh) => {
  if (!["all", "content", "learning", "settings", "recitation"].includes(domain)) return;
  pages.clear();
  if (refresh) for (const listener of listeners) listener();
});

export function useQuestionPages(params: PageParams, listingKey: string) {
  const query = pageQuery(params);
  const [epoch, refresh] = useState(0);
  const token = JSON.stringify([query, listingKey, epoch]);
  const [state, setState] = useState<{
    token: string;
    ready: boolean;
    value?: QuestionSummaryList;
    error: string;
  }>({ token, ready: false, error: "" });
  useEffect(() => {
    const listener = () => refresh((n) => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const current: PageParams = Object.fromEntries(new URLSearchParams(query));
    pages.activate(current);
    void checkReadVersion();
    pages
      .read(current, controller.signal)
      .then((value) => {
        if (!active) return;
        setState({ token, ready: true, value, error: "" });
        pages.activate(
          current,
          Math.max(1, Math.ceil(value.total / value.pageSize)),
        );
        // Current page paints first; only one nearby page is fetched at a time.
        timer = setTimeout(() => {
          if (
            document.visibilityState === "hidden" ||
            navigator.onLine === false
          )
            return;
          const connection = (
            navigator as Navigator & { connection?: { saveData?: boolean } }
          ).connection;
          if (connection?.saveData) return;
          void pages.warm(
            current,
            Math.max(1, Math.ceil(value.total / value.pageSize)),
            controller.signal,
          );
        }, 450);
      })
      .catch((error: Error) => {
        if (active && error.name !== "AbortError")
          setState((last) => ({
            ...last,
            token,
            ready: false,
            error: error.message,
          }));
      });
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, listingKey, epoch]);
  const cached = pages.peek(params);
  const error = state.token === token ? state.error : "";
  const ready = !!cached || (state.token === token && state.ready);
  const value = cached ?? state.value;
  return {
    data: value ? { ...value, key: ready ? listingKey : "stale" } : undefined,
    loading: !ready && !error,
    error,
    reload: useCallback(() => {
      pages.clear();
      refresh((n) => n + 1);
    }, []),
  };
}
