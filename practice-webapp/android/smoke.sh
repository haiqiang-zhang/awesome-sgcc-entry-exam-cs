#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
package=io.github.haiqiangzhang.sgccpractice
adb install build/SGCC-*.apk
adb shell svc wifi disable
adb shell svc data disable
for mode in gestural threebutton; do
  adb shell am force-stop "$package"
  adb shell cmd overlay enable-exclusive --category "com.android.internal.systemui.navbar.$mode"
  sleep 2
  adb shell am start -W -n "$package/.MainActivity"
  for i in {1..60}; do
    sleep 3
    if ! adb shell pidof "$package" >/dev/null; then break; fi
    if adb shell uiautomator dump /sdcard/sgcc.xml >/dev/null 2>&1 &&
       adb exec-out cat /sdcard/sgcc.xml > build/screen.xml &&
       grep -Eq '继续练习|浏览题库|当前总进度|开始练习' build/screen.xml; then
      node check-system-bars.mjs
      echo "Offline launch and system bars passed ($mode)"
      continue 2
    fi
  done
  adb logcat -d -t 400 'SGCC:V' 'AndroidRuntime:E' 'chromium:W' 'libc:E' 'DEBUG:E' '*:S' | tail -100
  head -c 2000 build/screen.xml || true
  exit 1
done
