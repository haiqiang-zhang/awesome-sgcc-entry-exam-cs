#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
package=io.github.haiqiangzhang.sgccpractice
# WebView buttons move with the device's density and language. Use their
# accessibility bounds, scrolling if the assistant options fill the screen.
tap_setup() {
  python3 - "$1" <<'PY'
import re, subprocess, sys, xml.etree.ElementTree as ET
screen = ET.parse('build/screen.xml')
for node in screen.iter('node'):
    if sys.argv[1] not in (node.get('text', '').strip(), node.get('content-desc', '').strip()):
        continue
    x, y, right, bottom = map(int, re.findall(r'-?\d+', node.get('bounds')))
    if right > x and bottom > y:
        subprocess.run(['adb', 'shell', 'input', 'tap', str((x+right)//2), str((y+bottom)//2)], check=True)
        sys.exit(0)
subprocess.run(['adb', 'shell', 'input', 'swipe', '160', '420', '160', '120', '350'], check=True)
sys.exit(1)
PY
}
adb install build/SGCC-*.apk
adb shell svc wifi disable
adb shell svc data disable
steps=("稍后设置" "跳过，开始练习")
step=0
for mode in gestural threebutton; do
  adb shell am force-stop "$package"
  adb shell cmd overlay enable-exclusive --category "com.android.internal.systemui.navbar.$mode"
  sleep 2
  adb shell am start -W -n "$package/.MainActivity"
  if [[ "$mode" == gestural ]]; then node check-launch.mjs; fi
  for i in {1..60}; do
    sleep 3
    if ! adb shell pidof "$package" >/dev/null; then break; fi
    adb shell uiautomator dump /sdcard/sgcc.xml >/dev/null 2>&1 || continue
    adb exec-out cat /sdcard/sgcc.xml > build/screen.xml || continue
    if (( step < 2 )); then
      if tap_setup "${steps[step]}"; then
        echo "Setup passed: ${steps[step]}"
        step=$((step + 1))
      fi
    elif grep -q '当前总进度' build/screen.xml; then
      node check-system-bars.mjs
      echo "Offline launch and system bars passed ($mode)"
      continue 2
    fi
  done
  adb logcat -d -t 400 'SGCC:V' 'AndroidRuntime:E' 'chromium:W' 'libc:E' 'DEBUG:E' '*:S' | tail -100
  head -c 2000 build/screen.xml || true
  exit 1
done

# Resolve through the exported filter, without naming the activity. Check the
# visible question and its stem, not merely that Android accepted the intent.
open_question() {
  local launch="$1" id="$2" stem="$3"
  adb shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE \
    -d "sgcc-practice://question/$id" -p "$package"
  for i in {1..40}; do
    sleep 2
    adb shell pidof "$package" >/dev/null || break
    adb shell uiautomator dump /sdcard/sgcc.xml >/dev/null 2>&1 || continue
    adb exec-out cat /sdcard/sgcc.xml > build/screen.xml || continue
    if grep -Fq "$id" build/screen.xml && grep -Fq "$stem" build/screen.xml; then
      echo "Offline question link passed ($launch, $id)"
      return
    fi
  done
  echo "Question link failed ($launch, $id)" >&2
  head -c 2500 build/screen.xml || true
  exit 1
}

pid=$(adb shell pidof "$package")
open_question warm q-000001 '控制器的组成部分'
test "$pid" = "$(adb shell pidof "$package")"
adb shell am force-stop "$package"
open_question cold q-000003 '必要组成部分'
