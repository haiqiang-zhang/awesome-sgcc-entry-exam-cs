import { HttpError } from "./errors.ts";

// Sign in with ChatGPT for open-source clients. Credentials stay in the host.
export interface AssistantConnection {
  readonly mode: "chatgpt" | "cli";
  readonly connected: boolean;
  accessToken(forceRefresh?: boolean): Promise<string>;
}

// Only these local messages may be persisted in a job or shown to a learner.
// Provider responses and transport diagnostics can include sensitive details.
export class PlanError extends Error {}

const invalidResponse = () =>
  new PlanError("ChatGPT 未返回完整的回答，请稍后重试。");

function requestError(status: number, code?: string): PlanError {
  if (status === 429 || code === "subscription_sharing_usage_limit_exceeded")
    return new PlanError("已达到使用限额，请在 ChatGPT 设置中查看用量。");
  if (status === 401 || code === "subscription_sharing_invalid_user")
    return new PlanError("ChatGPT 授权已失效，请在设置中重新登录。");
  if (status === 403 || code === "subscription_sharing_user_not_eligible")
    return new PlanError(
      "当前账户或工作区无法使用 ChatGPT Plan，请检查授权和使用权限。",
    );
  return new PlanError("暂时无法使用 ChatGPT，请稍后重试。");
}

// Events can span UTF-8 chunks, and a single read can contain multiple events.
// Only response.completed commits the answer, never a socket close or [DONE].
async function readAnswer(
  response: Response,
  signal: AbortSignal,
): Promise<string> {
  if (!response.body) throw invalidResponse();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "",
    output = "",
    bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) throw invalidResponse();
      bytes += value.length;
      if (bytes > 2_000_000) throw invalidResponse();
      pending += decoder.decode(value, { stream: true });
      const events = pending.split(/\r?\n\r?\n/);
      pending = events.pop()!;
      for (const event of events) {
        const data = event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (!data) continue;
        if (data === "[DONE]") throw invalidResponse();
        const item = JSON.parse(data);
        switch (item.type) {
          case "response.output_text.delta":
            if (typeof item.delta !== "string") throw invalidResponse();
            output += item.delta;
            if (output.length > 200_000) throw invalidResponse();
            break;
          case "response.completed":
            if (!output.trim()) throw invalidResponse();
            return output;
          case "response.incomplete":
            throw invalidResponse();
          case "response.failed":
          case "error":
            throw requestError(
              response.status,
              item.response?.error?.code ?? item.error?.code ?? item.code,
            );
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function askChatGPT(
  account: AssistantConnection,
  instructions: string,
  input: string,
  signal: AbortSignal,
): Promise<string> {
  let token = "";
  let refreshed = false;
  async function authorize(force: boolean) {
    signal.throwIfAborted();
    if (!account.connected || account.mode !== "chatgpt")
      throw requestError(401);
    token = await account.accessToken(force);
    if (!token) throw requestError(401);
  }
  async function send(
    path: "models" | "responses",
    body?: string,
  ): Promise<Response> {
    signal.throwIfAborted();
    const res = await fetch(`https://api.openai.com/v1/${path}`, {
      signal,
      redirect: "error",
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body
          ? { "Content-Type": "application/json", Accept: "text/event-stream" }
          : {}),
      },
      body,
    });
    if (res.ok) return res;
    await res.body?.cancel();
    if (res.status === 401 && !refreshed) {
      refreshed = true;
      await authorize(true);
      return send(path, body);
    }
    throw requestError(res.status);
  }
  try {
    await authorize(false);
    const models = await (await send("models")).json();
    const selected = Array.isArray(models?.models)
      ? models.models.find(
          (m: { visibility?: string; slug?: string }) =>
            m?.visibility === "list" &&
            typeof m.slug === "string" &&
            m.slug.trim(),
        )
      : undefined;
    if (!selected)
      throw new PlanError(
        "当前 ChatGPT 账户没有可用的模型，请检查工作区和授权。",
      );
    const response = await send(
      "responses",
      JSON.stringify({
        model: selected.slug,
        instructions,
        input: [{ role: "user", content: input }],
        store: false,
        stream: true,
      }),
    );
    return await readAnswer(response, signal);
  } catch (error) {
    if (signal.aborted)
      throw new PlanError(
        signal.reason?.name === "TimeoutError"
          ? "ChatGPT 请求超时，请稍后重试。"
          : "连接已更改，此次请求已停止。",
      );
    if (error instanceof PlanError) throw error;
    if (error instanceof HttpError) throw requestError(error.status);
    if (error instanceof SyntaxError) throw invalidResponse();
    throw new PlanError("暂时无法连接 ChatGPT，请检查网络后重试。");
  }
}
