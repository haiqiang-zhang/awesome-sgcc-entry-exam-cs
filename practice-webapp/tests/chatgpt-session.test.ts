import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { ChatGPTSession } from "../server/chatgpt-session.ts";

const issuer = "https://auth.openai.com";
const scope = "offline_access resource.invoke chatgpt.tokens.use.direct";
const client = "oaiapp_test";
const pair = await generateKeyPair("RS256");
const keys = createLocalJWKSet({ keys: [await exportJWK(pair.publicKey)] });

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "sgcc-auth-"));
  let params: URLSearchParams;
  let refreshes = 0;
  let exchanges = 0;
  let revoked = false;
  const config = {
    scope,
    subject: "student",
    refreshError: 0,
    badNonce: false,
    untrusted: false,
  };
  const http: typeof fetch = async (url, init) => {
    const fields = init?.body as URLSearchParams;
    assert.equal(fields.get("client_id"), client);
    if (String(url).endsWith("/revoke")) {
      assert.equal(fields.get("token"), "rotated");
      revoked = true;
      return new Response("");
    }
    assert.equal(String(url), issuer + "/api/accounts/oauth/token");
    assert.equal(fields.get("resource"), "https://api.openai.com/v1");
    if (fields.get("grant_type") === "refresh_token") {
      assert.equal(fields.get("refresh_token"), "renewable");
      refreshes++;
      if (config.refreshError)
        return Response.json(
          { error: { code: "refresh_token_reused" } },
          { status: config.refreshError },
        );
      return Response.json({
        access_token: "renewed",
        token_type: "Bearer",
        refresh_token: "rotated",
        expires_in: 3600,
      });
    }
    exchanges++;
    assert.equal(fields.get("grant_type"), "authorization_code");
    assert.equal(fields.get("redirect_uri"), params.get("redirect_uri"));
    assert.equal(
      createHash("sha256")
        .update(fields.get("code_verifier")!)
        .digest("base64url"),
      params.get("code_challenge"),
    );
    const id = await new SignJWT({
      nonce: config.badNonce ? "wrong" : params.get("nonce"),
      email: "test@example.org",
    })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject(config.subject)
      .setAudience(client)
      .setIssuer(issuer)
      .setExpirationTime("5m")
      .sign(
        config.untrusted
          ? (await generateKeyPair("RS256")).privateKey
          : pair.privateKey,
      );
    return Response.json({
      id_token: id,
      token_type: "Bearer",
      access_token: "test-access",
      refresh_token: config.scope === "openid" ? undefined : "renewable",
      expires_in: 3600,
      scope: config.scope,
    });
  };
  const open = () =>
    new ChatGPTSession(dir, true, "chatgpt", () => {}, keys, http);
  let session = open();
  t.after(() => {
    session.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    get session() {
      return session;
    },
    dir,
    config,
    counts: () => ({ exchanges, refreshes, revoked }),
    reopen() {
      session.close();
      session = open();
    },
    async start(id?: string) {
      const url = new URL(await session.start(id));
      assert.equal(
        url.origin + url.pathname,
        issuer + "/api/accounts/authorize",
      );
      params = url.searchParams;
      assert.equal(params.get("code_challenge_method"), "S256");
      assert.ok(params.get("scope")?.includes("chatgpt.tokens.use.direct"));
      const callback = new URL(params.get("redirect_uri")!);
      assert.equal(callback.hostname, "127.0.0.1");
      callback.searchParams.set("code", "single-use-test-code");
      callback.searchParams.set("state", params.get("state")!);
      if (!id) callback.searchParams.set("client_id", client);
      return { callback, params };
    },
  };
}

test("browser callback, PKCE, signed identity, renewal, restart and logout", async (t) => {
  const f = setup(t);
  const { callback, params } = await f.start();
  assert.equal(params.get("client_id"), "dynamic_agent_client");
  assert.match(params.get("ext_agent_host_id")!, /^urn:uuid:/);
  const bad = new URL(callback);
  bad.searchParams.set("state", "forged");
  assert.equal((await fetch(bad)).status, 400);
  assert.equal(f.counts().exchanges, 0);
  assert.equal((await fetch(callback)).status, 200);
  assert.ok(f.session.connected && f.session.status().welcome);
  f.session.acknowledge();
  const account = f.session.status().active;
  assert.ok(account);
  assert.doesNotMatch(
    JSON.stringify(f.session.status()),
    /renewable|test-access|oaiapp_test/,
  );
  const path = join(f.dir, "private", "chatgpt.json");
  if (process.platform !== "win32")
    assert.equal(statSync(path).mode & 0o777, 0o600);
  f.reopen();
  assert.equal(f.session.status().welcome, false);
  assert.equal(await f.session.accessToken(), "test-access");
  assert.deepEqual(
    await Promise.all([
      f.session.accessToken(true),
      f.session.accessToken(true),
    ]),
    ["renewed", "renewed"],
  );
  assert.equal(f.counts().refreshes, 1);
  await f.session.logout();
  assert.ok(f.counts().revoked);
  assert.doesNotMatch(
    readFileSync(path, "utf8"),
    /rotated|renewed|renewable|test-access/,
  );
  await assert.rejects(f.session.accessToken());
  const again = await f.start(account);
  assert.equal(
    again.params.get("ext_agent_host_id"),
    params.get("ext_agent_host_id"),
  );
  assert.notEqual(again.params.get("nonce"), params.get("nonce"));
  assert.equal(again.params.get("client_id"), client);
  assert.equal((await fetch(again.callback)).status, 200);
  assert.equal(f.session.status().accounts.length, 1);
  f.config.subject = "other";
  assert.equal((await fetch((await f.start(account)).callback)).status, 400);
  assert.equal(f.session.status().active, account);
});

test("untrusted ID tokens, missing plan permission, cancellation and reconsent", async (t) => {
  const f = setup(t);
  f.config.badNonce = true;
  assert.equal((await fetch((await f.start()).callback)).status, 400);
  f.config.badNonce = false;
  f.config.untrusted = true;
  assert.equal((await fetch((await f.start()).callback)).status, 400);
  assert.equal(f.session.status().active, undefined);
  f.config.untrusted = false;
  f.config.scope = "openid";
  assert.equal((await fetch((await f.start()).callback)).status, 400);
  assert.equal(f.session.connected, false);
  await assert.rejects(f.session.accessToken());
  const again = await f.start(f.session.status().active);
  assert.equal(again.params.get("prompt"), "consent");
  f.session.cancel();
  assert.equal(f.session.status().authorizing, false);
  const { callback } = await f.start();
  callback.searchParams.set("error", "access_denied");
  assert.equal((await fetch(callback)).status, 400);
  assert.equal(f.counts().exchanges, 3);
  assert.equal(f.session.connected, false);
});

test("temporary renewal failures retain credentials but revoked credentials are cleared", async (t) => {
  const f = setup(t);
  assert.equal((await fetch((await f.start()).callback)).status, 200);
  f.config.refreshError = 503;
  await assert.rejects(f.session.accessToken(true));
  assert.equal(f.session.connected, true);
  f.config.refreshError = 400;
  await assert.rejects(f.session.accessToken(true));
  f.reopen();
  assert.equal(f.session.connected, false);
  assert.ok(f.session.status().active);
  assert.equal(
    (await f.start(f.session.status().active)).params.get("client_id"),
    client,
  );
});
