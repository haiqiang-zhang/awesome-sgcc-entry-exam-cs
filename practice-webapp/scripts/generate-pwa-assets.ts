import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { launchScene } from "./launch-scene.ts";
import { LAUNCH_BACKGROUND } from "../shared/pwa-brand.ts";

const logo = await readFile(
  new URL("../public/grid-logo.svg", import.meta.url),
);
const icons = new URL("../public/icons/", import.meta.url);
await mkdir(icons, { recursive: true });
await writeFile(new URL("launch-scene.svg", icons), launchScene);

for (const size of [180, 192, 512, 1024]) {
  const markSize = size === 180 ? 116 : Math.round(size * 0.64);
  const mark = await sharp(logo).resize(markSize, markSize).png().toBuffer();
  const name = size === 180 ? "grid-apple-touch-icon-v2" : `grid-icon-${size}`;
  const png = await sharp({
    create: {
      width: size,
      height: size,
      channels: 3,
      background: LAUNCH_BACKGROUND,
    },
  })
    .composite([{ input: mark, gravity: "centre" }])
    .png({ compressionLevel: 9, palette: true, colours: 128 })
    .toBuffer();
  await writeFile(new URL(`${name}.png`, icons), png);
}
await copyFile(
  new URL("grid-icon-512.png", icons),
  new URL("grid-maskable-512.png", icons),
);
