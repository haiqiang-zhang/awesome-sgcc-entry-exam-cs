import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";

const desktop = import.meta.dirname;
const root = join(desktop, "..");
const staging = join(desktop, "app-build");
const site = join(staging, "site");
const { version: packageVersion } = JSON.parse(
  await readFile(join(root, "package.json"), "utf8"),
);
const version = process.env.SGCC_VERSION || packageVersion;
await rm(staging, { recursive: true, force: true });
await mkdir(site, { recursive: true });
for (const dir of ["content", "dist"]) {
  await cp(join(root, dir), join(site, dir), { recursive: true });
}
// Bundle the same question-link parser used by the web app into Electron.
await build({
  entryPoints: [join(desktop, "main.mjs")],
  outfile: join(staging, "main.mjs"),
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  external: ["electron"],
});
await cp(
  join(root, "public/icons/grid-icon-512.png"),
  join(staging, "icon.png"),
);
await writeFile(
  join(staging, "package.json"),
  JSON.stringify(
    {
      name: "sgcc-practice-desktop",
      productName: "SGCC Practice Desktop",
      description: "SGCC 计算机类招聘考试练习工具",
      version,
      main: "main.mjs",
      type: "module",
    },
    null,
    2,
  ),
);
await build({
  entryPoints: [join(root, "server/app.ts")],
  outfile: join(site, "server.mjs"),
  define: {
    __NATIVE_BUILD__: JSON.stringify({
      version,
      key: await readFile(join(desktop, "update-signing.pub"), "utf8"),
    }),
  },
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },
});
