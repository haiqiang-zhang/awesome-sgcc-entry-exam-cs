#!/usr/bin/env bash
# Linux x86-64, JDK 17+, Android SDK 35 and NDK r27 or newer.
set -euo pipefail
cd "$(dirname "$0")"
work="$PWD/build"
tools="$ANDROID_HOME/build-tools/35.0.0"
platform="$ANDROID_HOME/platforms/android-35/android.jar"
llvm="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64"
version=$(node -p "require('../desktop/app-build/package.json').version")
code=$(node -e '
  if (!/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){2}$/.test(process.argv[1])) throw Error("Expected x.y.z");
  const [major,minor,patch] = process.argv[1].split(".").map(Number);
  console.log(major*1000000 + minor*1000 + patch + 1);
' "$version")

rm -rf "$work"
mkdir -p "$work"/{assets,classes,dex,generated,res/drawable-nodpi,res/drawable,res/layout,res/xml,res/values}
cp ../desktop/app-build/icon.png "$work/res/drawable-nodpi/icon.png"
cp network_security_config.xml "$work/res/xml/"
cp styles.xml "$work/res/values/"
cp launch.xml "$work/res/layout/"
cp launch_sky.xml launch_dot.xml "$work/res/drawable/"
node launch-art.mjs "$work/res/drawable-nodpi"
(cd ../desktop/app-build/site && zip -q -r "$work/assets/site.zip" content dist server.mjs)
zip -qj "$work/assets/site.zip" entry.mjs ../desktop/local-server.mjs

# Full runtime, including node:sqlite. Verify before extracting native code.
curl -fLsS --retry 3 -o "$work/node.zip" \
  https://github.com/fogtape/nodejs-mobile/releases/download/v24.22.1-0/nodejs-mobile-android-24.22.1-0.zip
echo "d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250  $work/node.zip" | sha256sum -c -
unzip -q "$work/node.zip" -d "$work/node"
curl -fLsS --retry 3 https://raw.githubusercontent.com/nodejs/node/v24.22.1/LICENSE -o "$work/assets/LICENSE-node.txt"
echo "5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace  $work/assets/LICENSE-node.txt" | sha256sum -c -
compile_bridge() {
  local abi="$1" triple="$2" dest="$work/lib/$1"
  mkdir -p "$dest"
  cp "$work/node/bin/$abi/libnode.so" "$llvm/sysroot/usr/lib/$triple/libc++_shared.so" "$dest"
  "$llvm/bin/${triple}26-clang++" -std=c++20 -shared -fPIC -O2 -Wl,-z,max-page-size=16384 \
    -Wl,--no-undefined -isystem "$work/node/include/node" bridge.cpp -L"$dest" -lnode -o "$dest/libsgcc.so"
}
compile_bridge arm64-v8a aarch64-linux-android
compile_bridge x86_64 x86_64-linux-android

"$tools/aapt2" compile --dir "$work/res" -o "$work/res.zip"
"$tools/aapt2" link --java "$work/generated" -I "$platform" --manifest AndroidManifest.xml \
  --version-code "$code" --version-name "$version" --min-sdk-version 26 --target-sdk-version 35 \
  -A "$work/assets" -0 zip -o "$work/app.apk" "$work/res.zip"
javac -encoding UTF-8 --release 8 -classpath "$platform" -d "$work/classes" MainActivity.java LaunchLayout.java UpdateProvider.java "$work/generated/io/github/haiqiangzhang/sgccpractice/R.java"
"$tools/d8" --min-api 26 --lib "$platform" --output "$work/dex" "$work"/classes/io/github/haiqiangzhang/sgccpractice/*.class
(cd "$work" && zip -q -r app.apk lib && zip -qj app.apk dex/classes.dex)
"$tools/zipalign" -P 16 -f 4 "$work/app.apk" "$work/aligned.apk"
