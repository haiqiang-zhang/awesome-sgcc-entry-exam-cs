import { useCallback, useEffect, useRef, useState } from "react";
import type { ObsidianStatus } from "../../shared/obsidian";
import { api } from "../api";

const ACTIVE_INTERVAL_MS = 5_000;
const IDLE_INTERVAL_MS = 5 * 60_000;

/** Observe sync status without starting a sync or overlapping status requests. */
export function useObsidianStatus(enabled = true) {
  const [data, setData] = useState<ObsidianStatus>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(enabled);
  const [online, setOnline] = useState(() => navigator.onLine);
  const reloadRef = useRef<() => void>(() => {});
  const reload = useCallback(() => reloadRef.current(), []);

  useEffect(() => {
    if (!enabled) {
      setData(undefined);
      setError("");
      setLoading(false);
      reloadRef.current = () => {};
      return;
    }

    let active = true;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    let inFlight: Promise<void> | undefined;
    let refreshQueued = false;
    let lastResumeAt = -Infinity;
    const visible = () => document.visibilityState === "visible";
    let wasVisible = visible();
    let wasOnline = navigator.onLine;
    const clearTimer = () => {
      window.clearTimeout(timer);
      timer = undefined;
    };
    const refresh = (): Promise<void> => {
      if (!active) return Promise.resolve();
      if (inFlight) return inFlight;
      clearTimer();
      setOnline(navigator.onLine);
      if (!navigator.onLine) {
        setLoading(false);
        return Promise.resolve();
      }

      controller = new AbortController();
      const signal = controller.signal;
      setLoading(true);
      // Keep a prior error visible until a fresh response confirms the status.
      let delay = IDLE_INTERVAL_MS;
      inFlight = api
        .obsidianStatus(signal)
        .then((status) => {
          if (!active) return;
          setData(status);
          setError("");
          delay = status.syncing ? ACTIVE_INTERVAL_MS : IDLE_INTERVAL_MS;
        })
        .catch((reason: unknown) => {
          if (!active) return;
          setError(
            reason instanceof Error ? reason.message : "无法读取同步状态。",
          );
        })
        .finally(() => {
          inFlight = undefined;
          if (!active) return;
          setLoading(false);
          // A save/sync may finish while an earlier status request is still
          // pending. Confirm it with one subsequent read, without cancelling it.
          if (refreshQueued) {
            refreshQueued = false;
            if (visible() && navigator.onLine) {
              void refresh();
              return;
            }
          }
          // A slow response is allowed to finish before the next poll starts.
          if (visible() && navigator.onLine)
            timer = window.setTimeout(() => void refresh(), delay);
        });
      return inFlight;
    };

    const resume = (event: Event) => {
      const nowVisible = visible();
      const nowOnline = navigator.onLine;
      const becameVisible = nowVisible && !wasVisible;
      const becameOnline = nowOnline && !wasOnline;
      wasVisible = nowVisible;
      wasOnline = nowOnline;
      setOnline(nowOnline);
      if (!nowVisible || !nowOnline) {
        clearTimer();
        return;
      }
      // Mobile browsers often emit pageshow, focus and visibilitychange together.
      // Connectivity/visibility transitions must still refresh immediately even
      // if the preceding failed request or foreground event was very recent.
      if (
        !becameVisible &&
        !becameOnline &&
        event.type !== "online" &&
        Date.now() - lastResumeAt < 1_000
      )
        return;
      lastResumeAt = Date.now();
      // An in-flight request may describe the state before the app was hidden.
      if (inFlight) refreshQueued = true;
      else void refresh();
    };
    reloadRef.current = () => {
      if (inFlight) refreshQueued = true;
      else void refresh();
    };
    document.addEventListener("visibilitychange", resume);
    for (const event of ["focus", "pageshow", "online", "offline"])
      window.addEventListener(event, resume);
    if (visible()) void refresh();
    else setLoading(false);

    return () => {
      active = false;
      clearTimer();
      controller?.abort();
      reloadRef.current = () => {};
      document.removeEventListener("visibilitychange", resume);
      for (const event of ["focus", "pageshow", "online", "offline"])
        window.removeEventListener(event, resume);
    };
  }, [enabled]);

  return {
    data,
    error,
    loading,
    reload,
    online,
    statusUncertain: !online || Boolean(error),
  };
}
