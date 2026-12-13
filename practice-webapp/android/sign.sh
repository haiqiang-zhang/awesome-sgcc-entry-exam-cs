#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
version=$(node -p "require('../desktop/app-build/package.json').version")
umask 077
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
key="$temp/app.p12"
: "${ANDROID_KEYSTORE_BASE64:?Missing keystore}" "${ANDROID_KEYSTORE_PASSWORD:?Missing password}"
printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$key"
apk="build/SGCC-Practice-$version-Android.apk"
signer="$ANDROID_HOME/build-tools/35.0.0/apksigner"
"$signer" sign --ks "$key" --ks-pass env:ANDROID_KEYSTORE_PASSWORD --out "$apk" build/aligned.apk
"$signer" verify --verbose "$apk"
