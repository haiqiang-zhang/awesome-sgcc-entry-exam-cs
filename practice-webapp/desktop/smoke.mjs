import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// Pass a packaged executable to test exactly the same flow after packaging.
const packaged = process.argv[2];
const electron = packaged ?? (await import("electron")).default;

const profile = mkdtempSync(join(tmpdir(), "sgcc-smoke-"));
try {
  for (let i = 0; i < 2; i++) {
    const run = spawnSync(
      electron,
      [
        ...(packaged ? [] : [join(import.meta.dirname, "app-build")]),
        "--sgcc-smoke",
        "--",
        "sgcc-practice://question/q-000001",
      ],
      {
        env: {
          ...process.env,
          SGCC_DESKTOP_SMOKE_DATA: profile,
          SGCC_DESKTOP_SMOKE_RESTART: String(i),
        },
        stdio: "inherit",
        timeout: 120_000,
      },
    );
    if (run.error) throw run.error;
    if (run.status !== 0)
      throw new Error(`Electron exited ${run.status ?? run.signal}`);
    if (!existsSync(join(profile, "study", "study.sqlite")))
      throw new Error("No persisted database");
  }
} finally {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
