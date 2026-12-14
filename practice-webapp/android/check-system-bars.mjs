// Portrait Android 15 emulator. Visibility alone misses white icons on a white bar.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import sharp from "sharp";

const adb = (...args) => execFileSync("adb", args, { maxBuffer: 16 * 1024 * 1024 });
const windows = adb("shell", "dumpsys", "window").toString();
const { data, info } = await sharp(adb("exec-out", "screencap", "-p"))
  .removeAlpha()
  .greyscale()
  .raw()
  .toBuffer({ resolveWithObject: true });

for (const bar of ["statusBars", "navigationBars"]) {
  const bounds = windows.match(
    new RegExp(String.raw`type=${bar} frame=\[0,(\d+)\]\[${info.width},(\d+)\] visible=true`),
  );
  assert.ok(bounds, `${bar} must be visible`);
  const top = Number(bounds[1]);
  const bottom = Number(bounds[2]);
  assert.ok(top < bottom && bottom <= info.height);
  const pixels = data.subarray(top * info.width, bottom * info.width);
  const dark = pixels.filter((value) => value < 145).length;
  const light = pixels.filter((value) => value > 190).length;
  console.log(bar, { top, bottom, dark, light });
  assert.ok(dark > pixels.length * 0.003 && light > pixels.length / 2,
    `${bar} must have dark system icons on a light background`);
}
