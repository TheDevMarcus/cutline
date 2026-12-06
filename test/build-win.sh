#!/usr/bin/env bash
# Build the Windows installer. PUBLISH_MODE=always also uploads to the release.
cd "$(dirname "$0")/.."
: > build.log
export PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$HOME/.local/bin:$PATH"
export GH_TOKEN="$(gh auth token -u TheDevMarcus 2>/dev/null)"
export CSC_IDENTITY_AUTO_DISCOVERY=false

VERSION="$(node -p "require('./package.json').version")"
MODE="${PUBLISH_MODE:-never}"

if [ "$MODE" = "always" ]; then
  TAG="v$VERSION"
  # electron-builder runs one publisher per artifact and they race to CREATE
  # the release — the loser gets 422 already_exists and fails the build. Create
  # it up front so both publishers only ever upload.
  if ! gh release view "$TAG" --repo TheDevMarcus/cutline >/dev/null 2>&1; then
    git rev-parse "$TAG" >/dev/null 2>&1 || { echo "### no local tag $TAG" >> build.log; exit 1; }
    git push -q origin "$TAG" 2>/dev/null
    gh release create "$TAG" --repo TheDevMarcus/cutline \
      --title "Cutline $TAG" --notes "Release notes to follow." >> build.log 2>&1
    echo "### created release $TAG" >> build.log
  else
    echo "### release $TAG already exists" >> build.log
  fi
fi

echo "### node=$(node -v) wine=$(command -v wine) version=$VERSION mode=$MODE" >> build.log
npx electron-builder --win nsis --publish "$MODE" >> build.log 2>&1
echo "### exit=$?" >> build.log
