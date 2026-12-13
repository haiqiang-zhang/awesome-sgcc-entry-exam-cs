import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";

const desktop = import.meta.dirname;
const root = join(desktop, "..");
const staging = join(desktop, "app-build");
const site = join(staging, "site");
const { version } = JSON.parse(
  await readFile(join(root, "package.json"), "utf8"),
);
await mkdir(site, { recursive: true });
const { rm } = await import("node:fs/promises");
for (const dir of ["content", "dist"]) {
  // Replace generated staging directories, not the user's bank or database.
  await rm(join(site, dir), { recursive: true, force: true });
  await cp(join(root, dir), join(site, dir), { recursive: true });
}
for (const file of ["main.mjs", "local-server.mjs"])
  await cp(join(desktop, file), join(staging, file));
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
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },
});
