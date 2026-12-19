import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { sessionHeader, startLocalServer } from "./local-server.mjs";

const root = import.meta.dirname;
const dataDir = join(root, "..", "study");
const ready = join(root, "..", "ready.json");
try {
  const { createApp } = await import("./server.mjs");
  const editableContentDir = join(dataDir, "content");
  await mkdir(join(editableContentDir, "questions"), { recursive: true });
  const service = createApp({
    root,
    dataDir,
    editableContentDir,
    overlayContent: true,
    nativePlatform: "android",
    updates: { target: "Android.apk", directory: join(root, "..", "updates") },
    codexExecutable: "",
  });
  service.repo.catalog();
  const listen = port => startLocalServer(service.app, port, { cookie: true });
  // Keep WebView preferences across restarts, with a fallback for busy ports.
  const local = await listen(4320).catch(error => {
    if (error.code === "EADDRINUSE") return listen(0);
    throw error;
  });
  await writeFile(ready + ".tmp", JSON.stringify({
    origin: local.origin,
    token: local.requestHeaders[sessionHeader],
  }), { mode: 0o600 });
  await rename(ready + ".tmp", ready);
} catch (error) {
  console.error(error);
  await writeFile(ready, '{"failed":true}');
  process.exitCode = 1;
}
