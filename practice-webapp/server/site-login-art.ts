import { readFileSync } from "node:fs";

// Use the original onboarding assets. The release build embeds them so that
// sign-in works before the browser can fetch any protected application files.
export function loadLoginArt() {
  return {
    logo: readFileSync(
      new URL("../public/grid-logo.svg", import.meta.url),
      "utf8",
    ),
    landscape: readFileSync(
      new URL("../src/components/study-landscape.svg", import.meta.url),
      "utf8",
    ),
  };
}
