#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
version=$(node -p "require('../desktop/app-build/package.json').version")
umask 077
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
key="$temp/app.p12"
suffix=""
if [[ -n "${ANDROID_KEYSTORE_BASE64:-}" || -n "${ANDROID_KEYSTORE_PASSWORD:-}" ]]; then
  : "${ANDROID_KEYSTORE_BASE64:?Missing keystore}" "${ANDROID_KEYSTORE_PASSWORD:?Missing password}"
  printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$key"
else
  echo "::warning::Temporary Android test signature. Set both keystore secrets for in-place updates."
  suffix="-test"
  export ANDROID_KEYSTORE_PASSWORD="$(openssl rand -hex 24)"
  keytool -genkeypair -alias sgcc -keyalg RSA -keysize 3072 -validity 10000 -storetype PKCS12 \
    -keystore "$key" -storepass:env ANDROID_KEYSTORE_PASSWORD -dname "CN=SGCC Practice Test"
fi
apk="build/SGCC-Practice-$version-Android$suffix.apk"
signer="$ANDROID_HOME/build-tools/35.0.0/apksigner"
"$signer" sign --ks "$key" --ks-pass env:ANDROID_KEYSTORE_PASSWORD --out "$apk" build/aligned.apk
"$signer" verify --verbose "$apk"
