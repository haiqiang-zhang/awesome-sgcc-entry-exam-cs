#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v npm >/dev/null; then
  echo "请先安装 Node.js 24 或更高版本。"
  exit 1
fi
exec npm start
