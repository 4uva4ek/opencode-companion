#!/usr/bin/env sh
# Install a Tauri AppImage for the current user and add it to the application menu.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
if [ "$#" -eq 0 ]; then
  set -- "$root"/src-tauri/target/release/bundle/appimage/*.AppImage
fi
[ "$#" -eq 1 ] && [ -f "$1" ] || { echo "Pass one AppImage or run npm run package -- --bundles appimage" >&2; exit 1; }
target="${XDG_DATA_HOME:-$HOME/.local/share}/opencode-companion"
apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
icons="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/256x256/apps"

mkdir -p "$target" "$apps" "$icons"
install -m 755 "$1" "$target/Companion.AppImage.new"
mv -f "$target/Companion.AppImage.new" "$target/Companion.AppImage"
cp "$root/src-tauri/icons/icon.png" "$icons/opencode-companion.png"

cat > "$apps/opencode-companion.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=OpenCode Companion
Comment=Manage OpenCode models, agents, MCP servers and settings
Exec="$target/Companion.AppImage"
Icon=opencode-companion
Terminal=false
Categories=Development;Utility;
StartupWMClass=opencode-companion
EOF

update-desktop-database "$apps" 2>/dev/null || true
echo "Installed to $target"
