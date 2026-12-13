import { spawnSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

if (Number(process.versions.node.split(".")[0]) < 24) {
  console.error("请先安装 Node.js 24 或更高版本，再运行 npm start。");
  process.exit(1);
}
function npm(...args) {
  const { error, status } = spawnSync(
    process.execPath,
    [process.env.npm_execpath, ...args],
    { stdio: "inherit" },
  );
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}

const lock =
  String(statSync("package-lock.json").mtimeMs) +
  "-" +
  process.versions.modules;
const stamp = "node_modules/.practice-lock";
const install =
  !existsSync(stamp) ||
  readFileSync(stamp, "utf8") !== lock ||
  !existsSync("node_modules/vite");
if (install) {
  console.log("正在安装依赖，首次启动需要联网。");
  npm("ci", "--include=dev", "--no-audit", "--no-fund");
  writeFileSync(stamp, lock);
}

function changed(path, since) {
  const stat = statSync(path);
  if (stat.mtimeMs > since) return true;
  return (
    stat.isDirectory() &&
    readdirSync(path).some((name) => changed(join(path, name), since))
  );
}
const built = "dist-server/index.mjs";
const inputs = [
  "src",
  "server",
  "shared",
  "scripts",
  "index.html",
  "public",
  "vite.config.ts",
  "package.json",
];
if (
  install ||
  !existsSync(built) ||
  !existsSync("dist/index.html") ||
  inputs.some((path) => changed(path, statSync(built).mtimeMs))
) {
  console.log("正在构建应用。");
  npm("run", "bundle");
}
console.log("正在载入 Markdown 题库。");
await import("../dist-server/index.mjs");
