import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { BookOpenCheck } from "lucide-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const logo = renderToStaticMarkup(
  createElement(BookOpenCheck, {
    size: 512,
    color: "#1e55b3",
    strokeWidth: 1.8,
  }),
);
await mkdir("public/icons", { recursive: true });
await writeFile("public/grid-logo.svg", logo);
for (const size of [180, 192, 512, 1024]) {
  const mark = await sharp(Buffer.from(logo))
    .resize(Math.round(size * 0.64))
    .png()
    .toBuffer();
  const name = size === 180 ? "grid-apple-touch-icon-v2" : `grid-icon-${size}`;
  await sharp({
    create: { width: size, height: size, channels: 3, background: "#fff" },
  })
    .composite([{ input: mark, gravity: "centre" }])
    .png()
    .toFile(`public/icons/${name}.png`);
}
