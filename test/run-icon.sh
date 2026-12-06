#!/usr/bin/env bash
cd "$(dirname "$0")/.."
export CUTLINE_ICON=1 XDG_RUNTIME_DIR=/run/user/1000 DISPLAY=:0
export XAUTHORITY="$(ls /run/user/1000/xauth_* 2>/dev/null | head -1)"
timeout 60 ./node_modules/electron/dist/electron . --no-sandbox --disable-gpu 2>&1 | grep -E "icon.png|Error"
