import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { test, type TestContext } from "node:test";
import { createApp, type AppOptions } from "../server/app.ts";

const password = randomBytes(18).toString("hex");
const login = "/api/auth/login";
const account = "/api/codex/account";
const models = "/api/codex/models";
const forwarded = {
  host: "study.example",
  "x-forwarded-for": "192.0.2.40",
  "x-forwarded-proto": "https",
};

function sandbox(configure = false) {
  const root = mkdtempSync(join(tmpdir(), "sgcc-auth-"));
  if (configure) {
    const data = join(root, "data");
    execFileSync(process.execPath, ["scripts/set-password.mjs"], {
      env: { ...process.env, STUDY_DATA_DIR: data },
      input: password + "\n",
    });
    const file = join(data, "private", "site-password.json");
    assert.ok(!readFileSync(file, "utf8").includes(password));
  }
  return root;
}

async function open(t: TestContext, root: string, options: AppOptions = {}) {
  const service = createApp({
    root,
    importBank: false,
    codexExecutable: "",
    ...options,
  });
  const server = service.app.listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    server.closeAllConnections();
    service.close();
    rmSync(root, { recursive: true, force: true });
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const { port } = address;
  // Reach only the test server while preserving the browser's public Host.
  return async (
    path: string,
    headers: Record<string, string> = {},
    body?: object,
  ) => {
    const req = request({
      hostname: "127.0.0.1",
      port,
      path,
      method: body ? "POST" : "GET",
      headers: {
        ...(body && {
          origin: "https://study.example",
          "content-type": "application/json",
        }),
        ...headers,
      },
    });
    req.end(body && JSON.stringify(body));
    const [res] = await once(req, "response");
    const raw = await text(res);
    return {
      status: res.statusCode,
      headers: res.headers,
      raw,
      json: () => JSON.parse(raw),
    };
  };
}

test("the web and packaged defaults allow local use but reject remote assertions", async (t) => {
  for (const nativePlatform of [undefined, "android", "desktop"] as const) {
    const send = await open(t, sandbox(), { nativePlatform });
    const local = (await send("/api/health")).json();
    assert.equal(local.local, true);
    assert.equal(local.assistantAllowed, true);
    assert.equal(local.siteLogin, null);
    const fake = {
      ...forwarded,
      "x-sgcc-authenticated": "yes",
      "x-sgcc-proxy-key": randomBytes(32).toString("hex"),
    };
    assert.equal((await send(account, fake)).status, 403);
    assert.equal(
      (await send(models, { "x-forwarded-for": forwarded["x-forwarded-for"] }))
        .status,
      403,
    );
  }
});

test("a site session enables remote AI but not local files, and logout revokes the cookie", async (t) => {
  const root = sandbox(true);
  writeFileSync(
    join(root, "data/private/chatgpt.json"),
    JSON.stringify({
      host: "fixture",
      mode: "chatgpt",
      active: "a",
      accounts: [
        {
          id: "a",
          clientId: "test",
          subject: "test",
          tokens: {
            access: "mock-access",
            refresh: "mock-refresh",
            expires: Date.now() + 3600000,
            scopes: ["chatgpt.tokens.use.direct"],
          },
        },
      ],
    }),
  );
  const provider = t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "https://api.openai.com/v1/models");
    return Response.json({ models: [{ visibility: "list", slug: "fixture" }] });
  });
  const send = await open(t, root);
  const redirect = await send("/", { ...forwarded, accept: "text/html" });
  assert.equal(redirect.status, 303);
  assert.equal(redirect.headers.location, "/api/auth/sign-in");
  const page = await send(redirect.headers.location, forwarded);
  assert.equal(page.status, 200);
  assert.match(page.headers["cache-control"], /no-store/);
  // The login page must work before any private static files can be fetched.
  for (const asset of [
    "public/grid-logo.svg",
    "src/components/study-landscape.svg",
  ]) {
    assert.ok(page.raw.includes(readFileSync(asset, "utf8").trim()));
  }
  assert.doesNotMatch(page.raw, /<(?:link|img)\b|<script[^>]*\bsrc=/i);
  const csp = page.headers["content-security-policy"] ?? "";
  for (const tag of ["style", "script"]) {
    const nonce = page.raw.match(new RegExp(`<${tag} nonce="([^"]+)"`))?.[1];
    assert.ok(nonce && csp.includes(`${tag}-src 'nonce-${nonce}'`));
  }
  for (const path of [
    "/api/export",
    "/api/backup",
    account,
    models,
    "/api/codex/jobs/demo",
  ]) {
    const denied = await send(path, forwarded);
    assert.equal(denied.status, 401, path);
    assert.equal(denied.headers["x-sgcc-login-required"], "1");
  }
  assert.equal((await send("/api/codex/jobs", forwarded, {})).status, 401);
  assert.equal(provider.mock.callCount(), 0);
  const cross = { origin: "https://other.example" };
  assert.equal(
    (await send(login, { ...forwarded, ...cross }, { password })).status,
    403,
  );
  assert.equal(
    (await send(login, forwarded, { password: "incorrect-password" })).status,
    401,
  );
  const response = await send(login, forwarded, { password });
  assert.equal(response.status, 200);
  assert.equal(response.json().ok, true);
  const session = response.headers["set-cookie"][0];
  assert.match(session, /;\s*HttpOnly/i);
  assert.match(session, /;\s*Secure/i);
  assert.match(session, /;\s*SameSite=(Strict|Lax)/i);
  const signedIn = { ...forwarded, cookie: session.split(";")[0] };
  for (const path of [models, "/api/practice/recommendation"]) {
    assert.equal(
      (await send(path, { ...signedIn, "sec-fetch-site": "cross-site" }))
        .status,
      403,
    );
  }
  const health = (await send("/api/health", signedIn)).json();
  assert.equal(health.siteLogin, "password");
  assert.equal(health.codexAvailable, true);
  assert.equal(health.local, false);
  assert.equal(health.assistantAllowed, true);
  const status = await send(account, signedIn);
  assert.equal(status.json().local, false);
  assert.equal(status.json().assistantAllowed, true);
  assert.doesNotMatch(status.raw, /mock-access|mock-refresh/);
  assert.equal((await send(models, signedIn)).json().models[0].slug, "fixture");
  const selection = { account: "a", model: "fixture", effort: null };
  assert.equal((await send(models, signedIn, selection)).status, 200);
  assert.equal((await send("/api/codex/jobs", signedIn, {})).status, 400);
  assert.equal((await send("/api/obsidian/status", signedIn)).status, 403);
  const cli = { action: "mode", mode: "cli" };
  assert.equal(
    (await send(account, { ...signedIn, ...cross }, cli)).status,
    403,
  );
  assert.equal((await send(account, signedIn, cli)).json().mode, "cli");
  assert.equal((await send("/api/codex/handoff", signedIn, {})).status, 400);

  assert.equal((await send("/api/auth/logout", signedIn, {})).status, 200);
  assert.equal((await send(account, signedIn)).status, 401);
  assert.equal((await send(models, signedIn, selection)).status, 401);
  assert.equal(provider.mock.callCount(), 2);
});

test("repeated incorrect site passwords are rate limited", async (t) => {
  const send = await open(t, sandbox(true));
  for (let i = 0; i < 20; i++) {
    const response = await send(login, forwarded, {
      password: "incorrect-password",
    });
    if (response.status === 429) return;
    assert.equal(response.status, 401);
  }
  assert.fail("missing sign-in rate limit");
});

test("a trusted local proxy must supply its configured proof on each remote request", async (t) => {
  const proxyKey = randomBytes(32).toString("hex");
  const send = await open(t, sandbox(), { proxyKey });
  const fake = {
    ...forwarded,
    "x-sgcc-authenticated": "yes",
    "x-sgcc-proxy-key": randomBytes(32).toString("hex"),
  };
  assert.equal((await send(account, fake)).status, 403);
  const proxy = { ...forwarded, "x-sgcc-proxy-key": proxyKey };
  const health = await send("/api/health", proxy);
  assert.equal(health.json().siteLogin, "proxy");
  assert.equal(health.json().assistantAllowed, true);
  assert.equal(health.json().local, false);
  assert.ok(!health.raw.includes(proxyKey));
  assert.equal((await send(account, proxy)).status, 200);
  assert.equal((await send(account, forwarded)).status, 403);
});

test("password protection covers localhost, requires remote HTTPS and fails closed on invalid configuration", async (t) => {
  const root = sandbox(true);
  const send = await open(t, root);
  assert.equal((await send("/api/health")).status, 401);
  assert.equal(
    (
      await send("/api/auth/sign-in", {
        ...forwarded,
        "x-forwarded-proto": "http",
      })
    ).status,
    403,
  );
  const signedIn = await send(login, forwarded, { password });
  const cookie = signedIn.headers["set-cookie"][0].split(";")[0];
  const headers = { ...forwarded, cookie };
  assert.equal((await send("/api/auth/session", headers)).status, 204);
  assert.equal(
    (await send("/api/health", headers)).headers["x-sgcc-offline"],
    undefined,
  );
  assert.equal(
    (
      await send(
        "/api/auth/logout",
        { ...headers, "sec-fetch-site": "cross-site" },
        {},
      )
    ).status,
    403,
  );
  assert.equal((await send("/api/auth/session", headers)).status, 204);
  const options = { root, importBank: false };
  assert.throws(
    () => createApp({ ...options, proxyKey: randomBytes(32).toString("hex") }),
    /冲突/,
  );
  writeFileSync(join(root, "data/private/site-password.json"), "{");
  assert.throws(() => createApp(options), /密码文件无效/);
});
