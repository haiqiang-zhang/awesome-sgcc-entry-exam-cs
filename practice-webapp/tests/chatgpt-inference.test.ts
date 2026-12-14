import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  askChatGPT,
  type AssistantConnection,
} from "../server/chatgpt-inference.ts";
import { CodexService } from "../server/codex-service.ts";
import { openDatabase } from "../server/db.ts";
import { Repository } from "../server/repository.ts";

const id = "q-000001";
const account = () => ({
  mode: "chatgpt" as AssistantConnection["mode"],
  connected: true,
  accessToken: async (refresh?: boolean) =>
    refresh ? "fake-refreshed" : "fake-token",
});
const models = () =>
  Response.json({
    models: [
      { visibility: "hide", slug: "hidden" },
      { visibility: "list", slug: "first" },
      { visibility: "list", slug: "second" },
    ],
  });
function answer(text: string, end = "response.completed") {
  const sse =
    ": comment\r\n\r\nevent: response.output_text.delta\r\ndata: " +
    JSON.stringify({ type: "response.output_text.delta", delta: text }) +
    "\r\n\r\ndata: " +
    JSON.stringify({ type: end }) +
    "\n\n";
  const data = new TextEncoder().encode(sse);
  return new Response(
    new ReadableStream({
      start(controller) {
        // Include UTF-8, CRLF, and JSON split across arbitrary chunk boundaries.
        for (let i = 0; i < data.length; i += 3)
          controller.enqueue(data.subarray(i, i + 3));
        controller.close();
      },
    }),
  );
}
function setup(t: TestContext, timeout = 25000) {
  const repo = new Repository(openDatabase(":memory:"));
  repo.importQuestions([
    {
      id,
      type: "single",
      number: 1,
      banks: [{ id: "hengzhen", name: "练习" }],
      subjectId: "co",
      subject: "计算机组成原理",
      chapterId: null,
      chapter: null,
      stem: "哪个正确？ ![题图](/private/image.png)",
      options: [
        { key: "A", text: "选项甲" },
        { key: "B", text: "选项乙" },
      ],
      answer: ["A"],
      answerStatus: "matched",
      explanation: "参考解析",
      quality: "verified",
      issues: [],
      source: { file: "/private/source", pages: [] },
      markdownPath: "/private/file.md",
    },
  ]);
  repo.patchState(id, { note: "我的私人笔记" });
  const user = account();
  const service = new CodexService(
    repo,
    "/private/app",
    "/private/data",
    "",
    timeout,
    user,
  );
  t.after(() => {
    service.stop();
    repo.db.close();
  });
  return { user, service, repo };
}

test("ChatGPT explanation uses the first visible model and sends only question data", async (t) => {
  const { service, repo, user } = setup(t);
  const calls: Request[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(new Request(url, init));
    if (calls.length === 1) return new Response(null, { status: 401 });
    return calls.length === 2 ? models() : answer("这是讲解。");
  });
  user.connected = false;
  assert.throws(() => service.start(id, "讲解"), /登录 ChatGPT/);
  user.connected = true;
  const job = service.start(id, "为什么？");
  assert.throws(() => service.start(id, "再次提问"), /正在处理/);
  await t.waitFor(() => assert.ok(repo.job(job.id).status !== "running"));
  assert.deepEqual(repo.job(job.id), {
    id: job.id,
    status: "completed",
    output: "这是讲解。",
  });
  assert.deepEqual(
    calls.map((r) => [r.url, r.method, r.headers.get("Authorization")]),
    [
      ["https://api.openai.com/v1/models", "GET", "Bearer fake-token"],
      ["https://api.openai.com/v1/models", "GET", "Bearer fake-refreshed"],
      ["https://api.openai.com/v1/responses", "POST", "Bearer fake-refreshed"],
    ],
  );
  const body = await calls[2].json();
  assert.equal(body.model, "first");
  assert.equal(body.reasoning, undefined);
  assert.equal(body.stream, true);
  assert.equal(body.store, false);
  assert.equal(body.tools, undefined);
  assert.equal(body.input[0].role, "user");
  assert.match(body.input[0].content, /哪个正确.*选项甲.*参考解析/s);
  assert.match(body.input[0].content, /为什么/);
  assert.doesNotMatch(JSON.stringify(body), /private|私人笔记|history|fake-/);
  user.mode = "cli";
  assert.equal(service.available, false);
  assert.equal(service.cliAvailable, false);
});

test("explanations and recommendations use the chosen slug and provider-defined effort", async (t) => {
  const { service, user, repo } = setup(t);
  const selection = {
    model: "new-model",
    effort: "adaptive-plus" as string | null,
  };
  Object.assign(user, { selection });
  const calls: { model: string; reasoning?: { effort: string } }[] = [];
  const levels = ["none", "adaptive-plus"];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/models"))
      return Response.json({
        models: [
          { visibility: "list", slug: "first" },
          {
            visibility: "list",
            slug: "new-model",
            display_name: "New Model",
            supported_reasoning_levels: levels.map((effort) => ({ effort })),
          },
        ],
      });
    calls.push(JSON.parse(String(init.body)));
    return answer(JSON.stringify({ questionId: id, reason: "复习" }));
  });
  const explain = service.start(id, "讲解");
  await t.waitFor(() => assert.equal(repo.job(explain.id).status, "completed"));
  repo.saveRecommendationPreferences({
    engine: "codex",
    weights: [],
    accumulation: [],
  });
  assert.equal((await service.recommend()).engine, "codex");
  selection.effort = "none";
  assert.equal((await service.recommend()).engine, "codex");
  selection.effort = null;
  assert.equal((await service.recommend()).engine, "codex");
  assert.deepEqual(
    calls.map((c) => [c.model, c.reasoning]),
    [
      ["new-model", { effort: "adaptive-plus" }],
      ["new-model", { effort: "adaptive-plus" }],
      ["new-model", { effort: "none" }],
      ["new-model", undefined],
    ],
  );
  levels.pop();
  selection.effort = "adaptive-plus";
  const stale = service.start(id, "再讲一次");
  await t.waitFor(() => assert.equal(repo.job(stale.id).status, "failed"));
  assert.match(repo.job(stale.id).error!, /推理强度/);
  assert.equal(calls.length, 4);
});

test("a retired model never silently falls back to another model", async (t) => {
  const selected = {
    ...account(),
    selection: { model: "retired", effort: null },
  };
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    return models();
  });
  await assert.rejects(
    askChatGPT(selected, "", "", AbortSignal.timeout(2000)),
    /模型已不可用/,
  );
  assert.deepEqual(urls, ["https://api.openai.com/v1/models"]);
});

test("recommendations require opt-in, reject unknown choices and clear the cache on reset", async (t) => {
  const { service, repo } = setup(t);
  let choice = id;
  const prompts: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/models")) return models();
    prompts.push(String(init.body));
    return answer(JSON.stringify({ questionId: choice, reason: "复习存储器" }));
  });
  assert.equal((await service.recommend()).engine, "algorithm");
  assert.equal(prompts.length, 0);
  repo.saveRecommendationPreferences({
    engine: "codex",
    weights: [],
    accumulation: [],
  });
  const selected = await service.recommend();
  assert.equal(selected.recommendation?.codexReason, "复习存储器");
  assert.equal((await service.recommend()).engine, "codex");
  assert.equal(prompts.length, 1);
  assert.doesNotMatch(prompts[0], /private|选项甲|参考解析|私人笔记|history/);
  service.reset();
  choice = "other-question";
  const fallback = await service.recommend();
  assert.equal(fallback.engine, "algorithm");
  assert.equal(fallback.recommendation?.question.id, id);
  assert.equal(prompts.length, 2);
});

test("partial output, provider diagnostics and transport errors never become answers", async (t) => {
  const responses = [
    () => answer("草稿", "response.incomplete"),
    () =>
      new Response(
        'data: {"type":"response.output_text.delta","delta":"草稿"}\n\n',
      ),
    () =>
      new Response(
        'data: {"type":"error","code":"subscription_sharing_usage_limit_exceeded","message":"private"}\n\n',
      ),
    () => new Response("private", { status: 403 }),
    () =>
      Response.json(
        { error: { param: "reasoning.effort", message: "private" } },
        { status: 400 },
      ),
    () => {
      throw new Error("private");
    },
  ];
  t.mock.method(globalThis, "fetch", async (url: string) =>
    url.endsWith("/models") ? models() : responses.shift()!(),
  );
  for (const expected of [/完整/, /完整/, /用量/, /权限/, /推理强度/, /网络/]) {
    await assert.rejects(
      askChatGPT(account(), "", "", AbortSignal.timeout(2000)),
      (error: Error) => {
        assert.match(error.message, expected);
        assert.doesNotMatch(error.message, /private|草稿|fake-/);
        return true;
      },
    );
  }
});

test("logout cancels active jobs and timed out recommendations revert to local selection", async (t) => {
  const { service, repo } = setup(t, 40);
  const signals: AbortSignal[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        const signal = init.signal!;
        signals.push(signal);
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
  );
  const job = service.start(id, "讲解");
  await t.waitFor(() => assert.ok(signals.length === 1));
  service.reset();
  assert.equal(signals[0].aborted, true);
  await t.waitFor(() => assert.ok(repo.job(job.id).status === "failed"));
  repo.saveRecommendationPreferences({
    engine: "codex",
    weights: [],
    accumulation: [],
  });
  const pending = service.recommend();
  await t.waitFor(() => assert.ok(signals[1]?.aborted));
  const fallback = await pending;
  assert.equal(fallback.engine, "algorithm");
  assert.match(fallback.fallbackReason!, /超时/);
});

test(
  "server CLI is used only when selected, without requiring ChatGPT credentials",
  { skip: process.platform === "win32" },
  async (t) => {
    const { repo, user } = setup(t);
    const dir = mkdtempSync(join(tmpdir(), "sgcc-cli-test-"));
    const executable = join(dir, "fake-codex");
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(
      executable,
      `#!/bin/sh
case "$1" in
  --version|login) exit 0 ;;
  exec)
    cat >/dev/null
    echo '{"type":"item.completed","item":{"type":"agent_message","text":"CLI answer"}}'
    ;;
  *) exit 1 ;;
esac
`,
      { mode: 0o700 },
    );
    user.connected = false;
    const server = new CodexService(
      repo,
      dir,
      dir,
      executable,
      undefined,
      user,
    );
    t.after(() => server.stop());
    assert.equal(server.cliAvailable, true);
    assert.equal(server.available, false);
    assert.throws(() => server.start(id, "问题"), /登录 ChatGPT/);
    user.mode = "cli";
    assert.equal(server.available, true);
    const job = server.start(id, "问题");
    await t.waitFor(() => assert.equal(repo.job(job.id).status, "completed"));
    assert.equal(repo.job(job.id).output, "CLI answer");
  },
);
