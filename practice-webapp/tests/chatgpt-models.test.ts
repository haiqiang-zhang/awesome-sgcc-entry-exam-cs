import assert from "node:assert/strict";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createApp } from "../server/app.ts";

const automatic = { model: null, effort: null };
const choice = { model: "future-model", effort: "adaptive" };
const post = (body: object) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "sgcc-models-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "data", "private");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "chatgpt.json");
  const accounts = ["alice", "bob"].map((id) => ({
    id,
    clientId: "test-client-" + id,
    subject: "test-subject-" + id,
    tokens: {
      access: "test-access-" + id,
      refresh: "test-refresh-" + id,
      expires: Date.now() + 3600000,
      scopes: ["chatgpt.tokens.use.direct"],
    },
  }));
  writeFileSync(
    path,
    JSON.stringify({ host: "test", mode: "chatgpt", accounts }),
  );
  const localFetch = globalThis.fetch;
  const provider = { retired: false, failed: false, calls: 0 };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (String(url).endsWith("/oauth/revoke")) return new Response("");
    provider.calls++;
    assert.equal(String(url), "https://api.openai.com/v1/models");
    const auth = new Headers(init.headers).get("authorization");
    assert.match(auth ?? "", /^Bearer test-access-(alice|bob)$/);
    if (provider.failed)
      return new Response("provider-private", { status: 503 });
    const slug = auth === "Bearer test-access-alice" ? "model-a" : "model-b";
    const models = [
      { visibility: "hide", slug: "hidden" },
      { visibility: "list", slug, display_name: "Standard" },
      {
        visibility: "list",
        slug: choice.model,
        display_name: "Future Model",
        default_reasoning_level: "focused",
        supported_reasoning_levels: [
          { effort: "focused", description: "Focused" },
          { effort: choice.effort, description: "private metadata" },
        ],
        base_instructions: "provider-private",
      },
    ];
    if (provider.retired) models.pop();
    return Response.json({ models });
  });
  async function open(
    active: string,
    check: (models: string, account: string) => Promise<void>,
  ) {
    // Simulate restarting the host with a different saved profile selected.
    const saved = JSON.parse(readFileSync(path, "utf8"));
    writeFileSync(path, JSON.stringify({ ...saved, active }));
    const service = createApp({ root, importBank: false, codexExecutable: "" });
    const server = service.app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const base = "http://127.0.0.1:" + address.port + "/api/codex";
      await check(base + "/models", base + "/account");
    } finally {
      server.close();
      service.close();
    }
  }
  return { open, provider, request: localFetch };
}

test("the model picker refreshes the signed-in catalog and persists only valid per-account choices", async (t) => {
  const { open, provider, request } = setup(t);
  const selection = { account: "alice", ...choice };
  await open("alice", async (url) => {
    const response = await request(url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), {
      account: "alice",
      selection: automatic,
      models: [
        { slug: "model-a", displayName: "Standard", efforts: [] },
        {
          slug: choice.model,
          displayName: "Future Model",
          efforts: ["focused", choice.effort],
          defaultEffort: "focused",
        },
      ],
    });
    const result = await request(url, post(selection));
    assert.deepEqual((await result.json()).selection, choice);
    for (const model of ["hidden", "model-a"]) {
      const invalid = await request(url, post({ ...selection, model }));
      assert.ok(invalid.status >= 400 && invalid.status < 500);
    }
  });
  await open("bob", async (url) => {
    const catalog = await (await request(url)).json();
    assert.equal(catalog.account, "bob");
    assert.equal(catalog.models[0].slug, "model-b");
    assert.deepEqual(catalog.selection, automatic);
    const stale = await request(url, post(selection));
    assert.ok(stale.status >= 400 && stale.status < 500);
    assert.deepEqual((await (await request(url)).json()).selection, automatic);
  });
  await open("alice", async (url) => {
    assert.deepEqual((await (await request(url)).json()).selection, choice);
    provider.retired = true;
    const refreshed = await (await request(url)).json();
    assert.equal(refreshed.models.length, 1);
    assert.deepEqual(refreshed.selection, choice);
    const removed = await request(url, post(selection));
    assert.ok(removed.status >= 400 && removed.status < 500);
    const reset = await request(url, post({ account: "alice", ...automatic }));
    assert.deepEqual((await reset.json()).selection, automatic);
  });
});

test("catalog access rejects unauthenticated remote requests and hides provider errors", async (t) => {
  const { open, provider, request } = setup(t);
  await open("alice", async (url, account) => {
    const save = post({ account: "alice", ...choice });
    const remote = { "x-forwarded-for": "192.0.2.1" };
    assert.equal((await request(url, { headers: remote })).status, 403);
    for (const headers of [remote, { origin: "https://example.org" }]) {
      const res = await request(url, {
        ...save,
        headers: { ...save.headers, ...headers },
      });
      assert.equal(res.status, 403);
    }
    assert.equal(provider.calls, 0);
    provider.failed = true;
    const failed = await request(url);
    assert.equal(failed.ok, false);
    assert.doesNotMatch(
      await failed.text(),
      /provider-private|test-access|test-refresh/,
    );
    provider.failed = false;
    const calls = provider.calls;
    for (const action of [
      { action: "mode", mode: "cli" },
      { action: "mode", mode: "chatgpt" },
      { action: "logout" },
    ]) {
      assert.ok((await request(account, post(action))).ok);
      if (action.mode === "chatgpt") continue;
      for (const init of [undefined, save]) {
        const result = await request(url, init);
        assert.ok(result.status >= 400 && result.status < 500);
      }
    }
    assert.equal(provider.calls, calls);
  });
});
