import type { QuestionSummaryList } from "../../shared/types";
import { ReadCache } from "../read-cache";

export type PageParams = Record<string, string | number | undefined>;
type Page = { value: QuestionSummaryList; expires: number; bytes: number };
type Scope = { pages: Map<number, Page>; start: number; end: number };
export function pageQuery(params: PageParams) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (value !== undefined && value !== "") query.set(key, String(value));
  query.sort();
  return query.toString();
}
export function pageWindow(page: number, totalPages: number) {
  const end = Math.min(totalPages, Math.max(10, page + 5));
  const start = Math.max(1, Math.min(page - 4, end - 9));
  return { start, end: Math.min(totalPages, start + 9) };
}

/** Bounded per-filter page windows. Contents are summaries, never whole questions. */
export class QuestionPageCache {
  private scopes = new Map<string, Scope>();
  private pending = new ReadCache(0, 0);
  private generation = 0;
  private bytes = 0;
  constructor(
    private load: (
      params: PageParams,
      signal: AbortSignal,
    ) => Promise<QuestionSummaryList>,
    private now = Date.now,
    private maxScopes = 6,
    private maxBytes = 4 * 1024 * 1024,
  ) {}
  private key(params: PageParams) {
    return pageQuery({ ...params, page: undefined });
  }
  private scope(params: PageParams) {
    const key = this.key(params);
    let scope = this.scopes.get(key);
    if (!scope)
      scope = {
        pages: new Map(),
        start: Number(params.page) || 1,
        end: Number(params.page) || 1,
      };
    this.scopes.delete(key);
    this.scopes.set(key, scope);
    while (this.scopes.size > this.maxScopes)
      this.dropScope(this.scopes.keys().next().value!);
    return scope;
  }
  private dropPage(scope: Scope, page: number) {
    this.bytes -= scope.pages.get(page)?.bytes ?? 0;
    scope.pages.delete(page);
  }
  private dropScope(key: string) {
    const scope = this.scopes.get(key)!;
    for (const page of scope.pages.keys()) this.dropPage(scope, page);
    this.scopes.delete(key);
  }
  peek(params: PageParams): QuestionSummaryList | undefined {
    const scope = this.scopes.get(this.key(params));
    const page = scope?.pages.get(Number(params.page) || 1);
    if (!page || page.expires <= this.now()) return undefined;
    return page.value;
  }
  activate(params: PageParams, totalPages?: number) {
    const scope = this.scope(params);
    const page = Number(params.page) || 1;
    const known =
      totalPages ??
      Math.max(
        1,
        Math.ceil((this.peek(params)?.total ?? 0) / Number(params.pageSize)),
      );
    const window = pageWindow(page, Math.max(page, known));
    Object.assign(scope, window);
    for (const saved of scope.pages.keys())
      if (saved < window.start || saved > window.end)
        this.dropPage(scope, saved);
    return window;
  }
  async read(params: PageParams, signal?: AbortSignal) {
    if (signal?.aborted) throw signal.reason;
    const cached = this.peek(params);
    if (cached) {
      this.scope(params);
      return cached;
    }
    const generation = this.generation;
    const scope = this.scope(params);
    const page = Number(params.page) || 1;
    const value = await this.pending.read(
      pageQuery(params),
      (shared) => this.load(params, shared),
      signal,
    );
    if (generation !== this.generation)
      throw new DOMException("Page invalidated", "AbortError");
    if (
      this.scopes.get(this.key(params)) === scope &&
      page >= scope.start &&
      page <= scope.end
    ) {
      const bytes = JSON.stringify(value).length * 2;
      this.dropPage(scope, page);
      if (bytes <= this.maxBytes) {
        scope.pages.set(page, {
          value,
          bytes,
          expires: this.now() + 5 * 60_000,
        });
        this.bytes += bytes;
      }
      while (this.bytes > this.maxBytes) {
        const oldestKey = this.scopes.keys().next().value!;
        const oldest = this.scopes.get(oldestKey)!;
        if (this.scopes.size > 1) this.dropScope(oldestKey);
        else this.dropPage(oldest, oldest.pages.keys().next().value!);
      }
    }
    return value;
  }
  async warm(params: PageParams, totalPages: number, signal: AbortSignal) {
    const { start, end } = this.activate(params, totalPages);
    const page = Number(params.page) || 1;
    const nearby = Array.from(
      { length: Math.max(0, end - start + 1) },
      (_, i) => start + i,
    )
      .filter((p) => p !== page)
      .sort((a, b) => Math.abs(a - page) - Math.abs(b - page) || b - a);
    for (const neighbor of nearby) {
      if (signal.aborted) return;
      try {
        await this.read({ ...params, page: neighbor }, signal);
      } catch {
        return;
      } // Speculative work must not block or retry foreground reads.
    }
  }
  clear() {
    this.generation++;
    this.pending.clear();
    this.scopes.clear();
    this.bytes = 0;
  }
  inspect() {
    return {
      bytes: this.bytes,
      scopes: [...this.scopes].map(([key, value]) => ({
        key,
        pages: [...value.pages.keys()],
      })),
    };
  }
}
