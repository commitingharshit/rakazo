#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
  printf 'Usage: %s OUTPUT_DIRECTORY\n' "$0" >&2
  exit 2
fi
package_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
app="$1/Tailnet Viewer.app"
if [ -e "$app" ]; then
  printf 'Choose a directory without an existing Tailnet Viewer.app.\n' >&2
  exit 1
fi

swift build --package-path "$package_dir" -c release
bin_dir=$(swift build --package-path "$package_dir" -c release --show-bin-path)
mkdir -p "$app/Contents/MacOS"
install -m 755 "$bin_dir/TailnetViewer" "$app/Contents/MacOS/TailnetViewer"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Tailnet Viewer</string>
  <key>CFBundleDisplayName</key><string>Tailnet Viewer</string>
  <key>CFBundleExecutable</key><string>TailnetViewer</string>
  <key>CFBundleIdentifier</key><string>io.github.commitingharshit.tailnetviewer</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
codesign --sign - "$app"
printf '%s\n' "$app"
