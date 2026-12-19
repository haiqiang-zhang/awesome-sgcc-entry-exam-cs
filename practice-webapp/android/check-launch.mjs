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
  // Exclude the system buttons that can move to either edge in landscape.
  const side = width > height ? Math.floor(width * 0.1) : 0;
  for (let y = Math.floor(height * 0.1); y < until; y++) {
    for (let x = side; x < width - side; x++) {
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

// Sample the outer edge itself. A correctly centred logo alone would miss
// a padded white strip behind the gesture handle or the status bar.
function paperCoverage({ data, info: { width, height } }, bottom) {
  const rows = Math.ceil(height * 0.008);
  const start = bottom ? height - rows : 0;
  let matched = 0;
  for (let y = start; y < start + rows; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      if (data[i + 2] > 220 && data[i] - data[i + 2] >= 3) matched++;
    }
  }
  return matched / (width * rows);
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
  const minimum = Math.min(width, height) * 0.08;
  const title = bounds(frame, [32, 35, 40], height * 0.8);
  if (title.right - title.left < minimum) continue;
  const logo = bounds(frame, [25, 100, 79]);
  const sun = bounds(frame, [255, 202, 120], title.top);
  console.log("Android launch", { width, height, title, logo, sun });
  assert.ok(sun.right > sun.left && sun.bottom < title.top, "Missing sunrise");
  assert.ok(
    logo.right > logo.left &&
      logo.right < title.left &&
      logo.top < title.bottom &&
      logo.bottom > title.top,
    "Logo should sit alongside the title",
  );
  const offset = (logo.left + title.right - (width - 1)) / 2;
  assert.ok(
    Math.abs(offset) < width * 0.015,
    "Wordmark off center by " + offset + "px",
  );
  assert.ok(paperCoverage(frame, false) > 0.65, "Blank status bar band");
  assert.ok(paperCoverage(frame, true) > 0.65, "Blank navigation bar band");
  process.exit(0);
}
assert.fail("Android launch title did not appear");
