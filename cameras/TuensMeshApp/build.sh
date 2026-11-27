#!/bin/bash
# Builds "Tuens Mesh.app" and installs it to ~/Applications.
set -euo pipefail
cd "$(dirname "$0")"
APP="build/Tuens Mesh.app"
rm -rf build && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

swiftc -O -o "$APP/Contents/MacOS/TuensMesh" main.swift -framework Cocoa -framework WebKit

cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Tuens Mesh</string>
  <key>CFBundleDisplayName</key><string>Tuens Mesh</string>
  <key>CFBundleIdentifier</key><string>com.jpxco.tuensmesh</string>
  <key>CFBundleExecutable</key><string>TuensMesh</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <!-- the dashboard is plain http on localhost -->
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict>
</plist>
PLIST

if [ -f AppIcon.icns ]; then cp AppIcon.icns "$APP/Contents/Resources/"; fi
codesign --force --sign - "$APP" >/dev/null
mkdir -p "$HOME/Applications"
rm -rf "$HOME/Applications/Tuens Mesh.app"
cp -R "$APP" "$HOME/Applications/"
echo "Installed: $HOME/Applications/Tuens Mesh.app"
