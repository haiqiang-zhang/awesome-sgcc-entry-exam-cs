import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { desktopTarget, installDesktop, replaceMac } from "./installer.mjs";

test("match the architecture of the installed Electron app", () => {
  assert.equal(desktopTarget("win32", "x64"), "Windows-x64.exe");
  assert.equal(desktopTarget("darwin", "arm64"), "macOS-arm64.dmg");
  assert.equal(desktopTarget("darwin", "x64"), "macOS-x64.dmg");
  assert.throws(() => desktopTarget("darwin", "ia32"));
});

test("cancelling the confirmation does not open an installer or exit", async () => {
  await installDesktop("unused", "1.2.3", {
    app: { isPackaged: true, quit: () => assert.fail("quit") },
    shell: { openPath: () => assert.fail("installer opened") },
    dialog: { showMessageBox: async () => ({ response: 0 }) },
    window: { isDestroyed: () => false },
  });
});

test("Windows exits only after the installer was opened successfully", async () => {
  const actions = [];
  let error = "Access denied";
  const run = () =>
    installDesktop("installer.exe", "1.2.3", {
      app: { isPackaged: true, quit: () => actions.push("quit") },
      shell: {
        openPath: async (file) => {
          actions.push(file);
          return error;
        },
      },
      dialog: { showMessageBox: async () => ({ response: 1 }) },
      window: { isDestroyed: () => false },
      platform: "win32",
    });
  await assert.rejects(run, /Access denied/);
  assert.deepEqual(actions, ["installer.exe"]);
  error = "";
  await run();
  assert.deepEqual(actions, ["installer.exe", "installer.exe", "quit"]);
});

for (const rollback of [false, true]) {
  test(
    "Mac helper " +
      (rollback
        ? "restores the old app when opening fails"
        : "replaces the app after quit"),
    { skip: process.platform === "win32" },
    (t) => {
      const dir = mkdtempSync(join(tmpdir(), "sgcc-mac-install-"));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      const app = join(dir, "Study's mock app.app"),
        stage = join(dir, ".sgcc-new");
      const next = join(stage, "next.app");
      mkdirSync(next, { recursive: true });
      mkdirSync(app);
      writeFileSync(join(app, "version"), "old");
      writeFileSync(join(next, "version"), "new");
      const helper = replaceMac
        .replace("/usr/bin/open", rollback ? "false" : "true")
        .replace("/usr/bin/open", "true");
      execFileSync("/bin/bash", [
        "-c",
        helper,
        "sgcc-update",
        "2147483647",
        app,
        stage,
      ]);
      assert.equal(
        readFileSync(join(app, "version"), "utf8"),
        rollback ? "old" : "new",
      );
      assert.equal(existsSync(stage), false);
    },
  );
}
