export type QuestionListTab = "library" | "wrong" | "favorites";

const navigationKeys = [
  "bank",
  "subject",
  "chapter",
  "paper",
  "type",
  "filter",
  "q",
  "page",
  "collection",
  "sort",
  "exam",
  "source",
  "practiceOnly",
  "status",
] as const;
const storageKey = "sgcc-question-list-navigation-v1";
type NavigationStorage = Pick<Storage, "getItem" | "setItem">;

function clean(params: URLSearchParams): URLSearchParams {
  const result = new URLSearchParams();
  for (const key of navigationKeys) {
    const value = params.get(key);
    if (!value) continue;
    if (key === "page") {
      const page = Number(value);
      if (Number.isSafeInteger(page) && page > 1) result.set(key, String(page));
    } else result.set(key, value.slice(0, key === "q" ? 500 : 200));
  }
  return result;
}

/** Stores only each tab's browsing position; question data stays in its bounded cache. */
export class ListNavigation {
  private readonly tabs = new Map<QuestionListTab, string>();

  constructor(private readonly storage?: NavigationStorage) {
    try {
      const saved: unknown = JSON.parse(storage?.getItem(storageKey) ?? "{}");
      if (!saved || typeof saved !== "object") return;
      for (const tab of ["library", "wrong", "favorites"] as const) {
        const value = (saved as Record<string, unknown>)[tab];
        if (typeof value === "string")
          this.tabs.set(tab, clean(new URLSearchParams(value)).toString());
      }
    } catch {
      // Navigation still works when browser storage is unavailable or corrupted.
    }
  }

  restore(tab: QuestionListTab, params: URLSearchParams): URLSearchParams {
    // A deep link is a complete selection, not a patch to another visited scope.
    if (navigationKeys.some((key) => params.has(key))) return clean(params);
    return new URLSearchParams(this.tabs.get(tab) ?? "");
  }

  save(tab: QuestionListTab, params: URLSearchParams): void {
    const next = clean(params).toString();
    if (this.tabs.get(tab) === next) return;
    this.tabs.set(tab, next);
    try {
      this.storage?.setItem(
        storageKey,
        JSON.stringify(Object.fromEntries(this.tabs)),
      );
    } catch {
      // The in-memory copy continues to support tab switches in private mode.
    }
  }

  clear(tab: QuestionListTab): void {
    this.save(tab, new URLSearchParams());
  }
}

function browserStorage(): NavigationStorage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}

export const listNavigation = new ListNavigation(browserStorage());
