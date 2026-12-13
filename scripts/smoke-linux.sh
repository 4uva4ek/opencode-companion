#!/usr/bin/env bash
# Verify a packaged AppImage on headless hosts, without FUSE or a user config.
set -euo pipefail
if [[ $# != 1 || ! -x "$1" ]]; then
  echo "Usage: $0 path/to/Companion.AppImage" >&2
  exit 2
fi
image=$(realpath "$1")
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"
"$image" --appimage-extract >/dev/null
test -x squashfs-root/AppRun
export HOME="$scratch/home" XDG_RUNTIME_DIR="$scratch/run"
export XDG_CONFIG_HOME="$HOME/.config" XDG_DATA_HOME="$HOME/.local/share"
export XDG_CACHE_HOME="$HOME/.cache" OPENCODE_CONFIG_DIR="$HOME/.config/opencode"
export WEBKIT_DISABLE_DMABUF_RENDERER=1
umask 077
mkdir -p "$XDG_RUNTIME_DIR" "$OPENCODE_CONFIG_DIR"
echo '{"providers":{}}' > "$OPENCODE_CONFIG_DIR/opencode.json"
xvfb-run -a dbus-run-session -- bash -eu <<'SH'
./squashfs-root/AppRun >launch.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
if window=$(timeout 30 xdotool search --sync --onlyvisible --name '^OpenCode Companion$'); then
  # GTK can expose the window before WebKit renders or even starts.
  if timeout 15 import -pause 3 -window "$window" -crop 80%x70%+20+80 screenshot.png &&
      [[ $(identify -format '%k' screenshot.png) -gt 12 ]] && kill -0 "$pid"; then
    echo "OpenCode Companion window rendered"
    exit 0
  fi
fi
cat launch.log >&2
exit 1
SH
