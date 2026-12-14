import { build } from "esbuild";
import { loadLoginArt } from "../server/site-login-art.ts";

// A self-contained bundle lets each release run without development dependencies.
await build({
  entryPoints: ["server/index.ts"],
  outfile: "dist-server/index.mjs",
  bundle: true,
  define: { __LOGIN_ART__: JSON.stringify(loadLoginArt()) },
  platform: "node",
  target: "node24",
  format: "esm",
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },

  logLevel: "info",
});
