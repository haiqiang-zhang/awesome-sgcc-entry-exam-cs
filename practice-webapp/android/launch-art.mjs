// All three drawables are available before the offline question archive opens.
import { launchScene } from "../scripts/launch-scene.ts";
import sharp from "sharp";

const drawable = process.argv[2];
const mark = "../public/grid-logo.svg";
await sharp(mark).resize(144, 144).png().toFile(`${drawable}/launch_logo.png`);
// Keep the system splash mark inside the Android 12+ icon mask.
await sharp(mark)
  .resize(192, 192)
  .extend({ left: 192, right: 192, top: 192, bottom: 192, background: "#0000" })
  .png()
  .toFile(`${drawable}/launch_icon.png`);

await sharp(Buffer.from(launchScene), { density: 288 })
  .webp({ lossless: true })
  .toFile(`${drawable}/launch_scene.webp`);
