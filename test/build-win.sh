#!/usr/bin/env bash
cd "$(dirname "$0")/.."
: > build.log
export PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$HOME/.local/bin:$PATH"
export GH_TOKEN="$(gh auth token -u TheDevMarcus 2>/dev/null)"
export CSC_IDENTITY_AUTO_DISCOVERY=false
echo "### node=$(node -v) wine=$(command -v wine) token=${#GH_TOKEN} chars" >> build.log
npx electron-builder --win nsis --publish "${PUBLISH_MODE:-never}" >> build.log 2>&1
echo "### exit=$?" >> build.log
