#!/usr/bin/env bash
cd "$(dirname "$0")/.."
: > exp.log
export CUTLINE_EXP=1 XDG_RUNTIME_DIR=/run/user/1000 DISPLAY=:0
export XAUTHORITY="$(ls /run/user/1000/xauth_* 2>/dev/null | head -1)"
timeout 180 ./node_modules/electron/dist/electron . --no-sandbox --disable-gpu >> exp.log 2>&1
echo "### exit=$?" >> exp.log
