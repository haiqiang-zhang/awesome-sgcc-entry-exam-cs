import { checkSiteResponse } from "./site-session";
import { invalidateReads, type ReadDomain } from "./read-cache";

export function mutationDomain(path: string): ReadDomain | undefined {
  if (/^\/questions\/[^/]+\/recitation$/.test(path)) return "recitation";
  if (/^\/questions\/[^/]+\/(?:attempts|state)(?:\?|$)/.test(path))
    return "learning";
  if (
    /^\/simulations\/sessions\/[^/]+\/(?:submit|questions\/\d+\/state)$/.test(
      path,
    )
  )
    return "learning";
  if (path === "/app-update") return undefined;
  if (path.startsWith("/simulations") || path.startsWith("/auth/")) return undefined;
  if (path.startsWith("/practice/rounds")) return "rounds";
  // Mock records now contribute mistake sources to the shared question state.
  if (path.startsWith("/mock-exams")) return "learning";
  if (
    /^\/(?:settings|recitation-preferences|recommendation-preferences)/.test(
      path,
    )
  )
    return "settings";
  if (/^\/(?:codex\/|obsidian\/|practice\/recommendation)/.test(path))
    return undefined;
  return "all";
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export const REQUEST_TIMEOUT_MS = 15_000;
export interface RequestOptions extends RequestInit {
  timeoutMs?: number;
}

export async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const {
    timeoutMs = REQUEST_TIMEOUT_MS,
    signal: callerSignal,
    ...init
  } = options;
  const writing = !!init.method && init.method !== "GET";
  const domain = writing ? mutationDomain(path) : undefined;
  if (import.meta.env?.MODE !== "native" && globalThis.navigator?.onLine === false && writing) {
    throw new Error("当前离线，请联网后重试；答案尚未提交。");
  }
  if (domain) invalidateReads(true, domain, false);
  const controller = new AbortController();
  const cancel = () => controller.abort(callerSignal?.reason);
  callerSignal?.addEventListener("abort", cancel, { once: true });
  if (callerSignal?.aborted) cancel();
  const timer = setTimeout(
    () =>
      controller.abort(new DOMException("Request timed out", "TimeoutError")),
    timeoutMs,
  );
  let stopWaiting = () => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    const onAbort = () => reject(controller.signal.reason);
    stopWaiting = () => controller.signal.removeEventListener("abort", onAbort);
    if (controller.signal.aborted) onAbort();
    else controller.signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    const operation = async () => {
      controller.signal.throwIfAborted();
      const headers = new Headers(init.headers);
      if (!headers.has("Content-Type"))
        headers.set("Content-Type", "application/json");
      const response = await fetch(`/api${path}`, {
        ...init,
        headers,
        credentials: "same-origin",
        signal: controller.signal,
      });
      checkSiteResponse(response);
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new ApiError(
          typeof body.error === "string"
            ? body.error
            : `请求失败（${response.status}）`,
          response.status,
        );
      }
      const value = (await response.json()) as T;
      return value;
    };
    // Bound the whole response, including a stalled body or service worker.
    return await Promise.race([aborted, operation()]);
  } catch (error) {
    if (callerSignal?.aborted) throw callerSignal.reason;
    if (controller.signal.reason?.name === "TimeoutError") {
      throw new Error(
        writing
          ? "连接超时，暂未确认保存结果；请刷新后查看记录。"
          : "连接超时，请重试；请检查服务是否已启动。",
      );
    }
    if (error instanceof ApiError) throw error;
    throw new Error("暂时无法连接服务器，请检查网络后重试。");
  } finally {
    // A failed response can still represent a committed server-side write.
    // Reads made while that write was pending must not survive its completion.
    if (domain) invalidateReads(true, domain);
    clearTimeout(timer);
    stopWaiting();
    callerSignal?.removeEventListener("abort", cancel);
  }
}
