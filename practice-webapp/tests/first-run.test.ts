import { strict as assert } from "node:assert";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../server/app.ts";

const json = (body: object, method = "POST") => ({
  headers: { "Content-Type": "application/json" },
  method,
  body: JSON.stringify(body),
});

test("onboarding persists a date and completion across native restarts without study records", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "sgcc-onboarding-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const plan = { examDate: "2028-02-29", onboardingComplete: true };
  for (const nativePlatform of ["android", "desktop", undefined] as const) {
    const service = createApp({
      root,
      importBank: false,
      nativePlatform,
      codexExecutable: "",
    });
    const server = service.app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const base = "http://127.0.0.1:" + address.port + "/api";
      const url = base + "/settings/study-plan";
      const account = base + "/codex/account";
      const initial = await (await fetch(url)).json();
      assert.deepEqual(
        initial,
        nativePlatform === "android"
          ? { examDate: "", onboardingComplete: false }
          : plan,
      );
      for (const examDate of [
        "2027-02-29",
        "2027-14-01",
        "invalid",
        "2027-01-01T08:00:00Z",
        null,
      ]) {
        assert.equal(
          (await fetch(url, json({ ...plan, examDate }, "PUT"))).status,
          400,
        );
      }
      const save = await fetch(url, json(plan, "PUT"));
      assert.deepEqual(await save.json(), plan);
      assert.equal(
        service.db.prepare("SELECT count(*) n FROM attempts").get()?.n,
        0,
      );
      const status = await (await fetch(account)).json();
      assert.equal(status.mode, "chatgpt");
      assert.equal(status.connected, false);
      assert.equal(status.native, Boolean(nativePlatform));
      const cli = json({ action: "mode", mode: "cli" });
      assert.equal(
        (
          await fetch(account, {
            ...cli,
            headers: { ...cli.headers, "x-forwarded-for": "192.0.2.2" },
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await fetch(account, {
            ...cli,
            headers: { ...cli.headers, origin: "https://example.org" },
          })
        ).status,
        403,
      );
      const response = await fetch(account, cli);
      if (nativePlatform) {
        assert.equal(response.status, 400);
        assert.equal(
          (await fetch(base + "/codex/handoff", json({}))).status,
          403,
        );
        const auth = await (
          await fetch(account, json({ action: "login" }))
        ).json();
        assert.equal(
          new URL(auth.authorizationUrl).hostname,
          "auth.openai.com",
        );
        assert.equal(auth.authorizing, true);
        const pending = await (await fetch(account)).json();
        assert.ok(pending.authorizing && !pending.authorizationUrl);
        assert.equal(
          (await (await fetch(account, json({ action: "cancel" }))).json())
            .authorizing,
          false,
        );
      } else {
        assert.equal((await response.json()).mode, "cli");
        assert.equal(
          (
            await (
              await fetch(account, json({ action: "mode", mode: "chatgpt" }))
            ).json()
          ).mode,
          "chatgpt",
        );
        assert.equal(
          (await fetch(url, json({ ...plan, examDate: "" }, "PUT"))).status,
          200,
        );
        assert.equal(
          (await (await fetch(url)).json()).onboardingComplete,
          true,
        );
      }
    } finally {
      server.close();
      server.closeAllConnections();
      service.close();
    }
  }
});
