#!/usr/bin/env bash
# Launch Cutline. Uses the real Electron binary directly so it works even when
# node isn't on PATH (nvm shells, desktop launchers, .desktop files).
cd "$(dirname "$0")"

ELECTRON=node_modules/electron/dist/electron
if [ ! -x "$ELECTRON" ]; then
  echo "Cutline: dependencies missing. Run 'npm install' first." >&2
  exit 1
fi

# Plasma Wayland on the Deck: Electron needs the Xwayland auth file.
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
if [ -z "$DISPLAY" ] && [ -z "$WAYLAND_DISPLAY" ]; then
  export DISPLAY=:0
  XA="$(ls "$XDG_RUNTIME_DIR"/xauth_* 2>/dev/null | head -1)"
  [ -n "$XA" ] && export XAUTHORITY="$XA"
fi

exec "$ELECTRON" . --no-sandbox --disable-gpu "$@"
