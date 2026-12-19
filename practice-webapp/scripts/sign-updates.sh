#!/usr/bin/env bash
# Sign only the four fixed release artifacts. The private key never goes in a package.
set -euo pipefail
umask 077
: "${ANDROID_KEYSTORE_BASE64:?Missing keystore}" "${ANDROID_KEYSTORE_PASSWORD:?Missing password}"
key="$(dirname "$0")/../desktop/update-signing.pub"
[[ "$1" =~ ^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$ ]] || exit 1
files=("SGCC-Practice-$1-"{Android.apk,macOS-arm64.dmg,macOS-x64.dmg,Windows-x64.exe})
for f in "${files[@]}"; do test -s "$f"; done
sha256sum "${files[@]}" > SHA256SUMS.txt
printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode |
  openssl pkcs12 -passin env:ANDROID_KEYSTORE_PASSWORD -nodes -nocerts |
  openssl dgst -sha256 -sign /dev/stdin -out SHA256SUMS.txt.sig SHA256SUMS.txt
openssl dgst -sha256 -verify "$key" -signature SHA256SUMS.txt.sig SHA256SUMS.txt
