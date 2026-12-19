// A full-width TextView can be centered while its glyphs still hug the left edge.
// Measure painted pixels on the offline emulator, before the WebView takes over.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";

function bounds({ data, info: { width, height } }, rgb, until = height) {
  let left = width,
    right = -1,
    top = height,
    bottom = -1;
  for (let y = Math.floor(height * 0.1); y < until; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      if (
        Math.abs(data[i] - rgb[0]) > 6 ||
        Math.abs(data[i + 1] - rgb[1]) > 6 ||
        Math.abs(data[i + 2] - rgb[2]) > 6
      )
        continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return { left, right, top, bottom };
}

// Allow the OS splash to finish on slower runners.
for (let i = 0; i < 8; i++) {
  await delay(350);
  const png = execFileSync("adb", ["exec-out", "screencap", "-p"], {
    maxBuffer: 16 * 1024 * 1024,
  });
  const frame = await sharp(png)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = frame.info;
  const title = bounds(frame, [21, 47, 39], height * 0.7);
  if (title.right - title.left < width * 0.08) continue;
  const logo = bounds(frame, [25, 100, 79], title.top);
  console.log("Android launch", { width, height, title, logo });
  for (const [name, box] of Object.entries({ title, logo })) {
    assert.ok(box.right - box.left > width * 0.08, name + " should be visible");
    const offset = (box.left + box.right - (width - 1)) / 2;
    assert.ok(
      Math.abs(offset) < width * 0.015,
      name + " off center by " + offset + "px",
    );
  }
  assert.ok(
    logo.bottom < title.top && title.bottom > title.top,
    "Unexpected launch layout",
  );
  process.exit(0);
}
assert.fail("Android launch title did not appear");
