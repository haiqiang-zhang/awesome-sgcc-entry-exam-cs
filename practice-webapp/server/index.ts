import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createApp } from "./app.ts";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = resolve(process.env.STUDY_DATA_DIR ?? `${root}/data`);
const service = createApp({
  root,
  proxyKey: process.env.STUDY_PROXY_KEY_FILE === undefined
    ? undefined
    : readFileSync(process.env.STUDY_PROXY_KEY_FILE, "utf8").trim(),
  dataDir,
  contentDir: process.env.STUDY_CONTENT_DIR,
  editableContentDir: process.env.STUDY_EDITABLE_CONTENT_DIR,
  watchContent: true,
  codexExecutable: process.env.STUDY_CODEX_EXECUTABLE ?? "codex",
});
// Prepare immutable content before accepting traffic, including the first visit.
service.repo.catalog();
const port = Number(process.env.PORT ?? 4318);
const host = process.env.STUDY_HOST || "127.0.0.1";
const server = service.app.listen(port, host, () => {
  console.log(
    `题库已就绪，共 ${service.repo.activeQuestionCount()} 道题。打开 http://${host}:${port}`,
  );
});
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    server.close(() => {
      service.close();
      process.exit(0);
    });
  });
