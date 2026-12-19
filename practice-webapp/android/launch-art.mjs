// Bundle the same vector artwork as onboarding, available before site.zip is unpacked.
import sharp from "sharp";

const drawable = process.argv[2];
await sharp("../public/grid-logo.svg")
  .resize(304, 304)
  .png({ palette: true })
  .toFile(`${drawable}/launch_logo.png`);
await sharp("../src/components/study-landscape.svg")
  .resize(2088, 654)
  .png({ palette: true })
  .toFile(`${drawable}/launch_landscape.png`);
