#!/usr/bin/env bash
cd "$(dirname "$0")/.."
: > trial.log
export CUTLINE_TRIAL_FILE="${1:-$PWD/test/input/images.jpg}"
export XDG_RUNTIME_DIR=/run/user/1000 DISPLAY=:0
export XAUTHORITY="$(ls /run/user/1000/xauth_* 2>/dev/null | head -1)"
timeout 150 ./node_modules/electron/dist/electron . --no-sandbox --disable-gpu >> trial.log 2>&1
echo "### exit=$?" >> trial.log
