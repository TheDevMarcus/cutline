#!/usr/bin/env bash
cd "$(dirname "$0")/.."
: > shots.log
export CUTLINE_SHOTS=1
export ELECTRON_DISABLE_SECURITY_WARNINGS=1
export XDG_RUNTIME_DIR=/run/user/1000
export DISPLAY=:0
export XAUTHORITY="$(ls /run/user/1000/xauth_* 2>/dev/null | head -1)"
timeout 120 ./node_modules/electron/dist/electron . \
  --no-sandbox --disable-gpu --disable-dev-shm-usage --disable-software-rasterizer >> shots.log 2>&1
echo "### exit=$?" >> shots.log
