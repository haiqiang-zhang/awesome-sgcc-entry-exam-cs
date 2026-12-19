import { readFile } from "node:fs/promises";

// Reuse the login illustration's paths, cropping to the towers. The sunrise
// palette is local to this card so the sign-in and onboarding art stay intact.
const colors: Record<string, string> = {
  "#a6d4c3": "#c5cfd2",
  "#d2e8df": "#e8dcd3",
  "#468b79": "#59687a",
  "#fff8de": "#ffca78",
  "#73ae9e": "#8c9298",
  "#7abfa8": "#a2b4c1",
  "#428c79": "#60738a",
  "#286f60": "#34475b",
  "#44967d": "#7d94ab",
  "#26785f": "#556f89",
  "#14644e": "#374f68",
};
const landscape = (
  await readFile(
    new URL("../src/components/study-landscape.svg", import.meta.url),
    "utf8",
  )
)
  .replace(/#[0-9a-f]{6}/gi, (color) => colors[color] ?? color)
  .replace(
    /viewBox="[^"]+"/,
    'x="25" y="21" width="202" height="131" viewBox="-10 -14 358 232"',
  );
export const launchScene = `<svg xmlns="http://www.w3.org/2000/svg" width="252" height="190" viewBox="0 0 252 190">
  <defs>
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="#e3ecf2"/>
      <stop offset=".68" stop-color="#ffebcf"/>
    </linearGradient>
    <clipPath id="photo"><rect x="25" y="21" width="202" height="131" rx="16"/></clipPath>
    <filter id="soft" x="-30%" y="-40%" width="160%" height="180%">
      <feGaussianBlur stdDeviation="6"/>
    </filter>
    <filter id="edge" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="1.4"/>
    </filter>
  </defs>
  <g transform="rotate(-4 126 86.5)">
    <rect x="23" y="23" width="206" height="145" rx="23" fill="#503a1f" opacity=".13" filter="url(#soft)"/>
    <rect x="18" y="16" width="216" height="145" rx="23" fill="#463627" opacity=".09" filter="url(#edge)"/>
    <rect x="18" y="14" width="216" height="145" rx="23" fill="white"/>
    <g clip-path="url(#photo)">
      <rect x="25" y="21" width="202" height="131" fill="url(#sky)"/>
      ${landscape}
    </g>
  </g>
</svg>`;
