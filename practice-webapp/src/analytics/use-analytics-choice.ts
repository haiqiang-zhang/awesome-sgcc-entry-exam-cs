import { useState } from "react";

export function useAnalyticsChoice(name: string, fallback: string) {
  const key = `sgcc.analytics.v1.${name}`;
  const [value, setValue] = useState(() => {
    try {
      return window.localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  });

  function select(next: string) {
    setValue(next);
    try {
      window.localStorage.setItem(key, next);
    } catch {
      // Keep the control usable when browser storage is unavailable.
    }
  }

  return [value, select] as const;
}
