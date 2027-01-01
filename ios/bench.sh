#!/bin/zsh
# Measures the game on the real iPhone: how long each frame takes, and which part of it costs the most.
# The phone has to be unlocked. Takes about three minutes, leaves the saved game alone, and puts the normal app back after.
set -euo pipefail
cd "$(dirname "$0")/.."
npx tsc --noEmit
node tools/bake-phone.mjs
npx vite build --mode bench --logLevel warn
# The app has the packed pictures, so the ordinary ones would only make it twice as big.
rm -rf dist/textures/*.jpg dist/textures/people dist/models/{street-kit,street-kit-lite,trees}.glb
cd ios
export CROSSROADS_TEAM=$(security find-certificate -c "Apple Development" -p | openssl x509 -noout -subject -nameopt multiline | awk -F' = ' '/organizationalUnitName/ {print $2; exit}')
xcodegen generate --quiet
xcodebuild -project Crossroads.xcodeproj -scheme Crossroads -configuration Debug -destination 'generic/platform=iOS' -derivedDataPath build -allowProvisioningUpdates -quiet build 2>/dev/null
phone=$(xcrun devicectl list devices 2>/dev/null | awk '/physical/ && /iPhone/' | grep -oE '[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}|[0-9A-F]{8}-[0-9A-F]{16}' | head -1)
[[ -z "$phone" ]] && { echo "No iPhone found."; exit 1; }
# It can only be started on an unlocked phone.
for try in {1..90}; do
  xcrun devicectl device info lockState --device "$phone" 2>/dev/null | grep -q "passcodeRequired: false" && break
  (( try == 90 )) && { echo "The iPhone stayed locked."; exit 1; }
  sleep 4
done
# Over Wi-Fi the connection sometimes drops halfway.
for try in 1 2 3 4; do
  xcrun devicectl device install app --device "$phone" build/Build/Products/Debug-iphoneos/Crossroads.app > /dev/null && break
  (( try == 4 )) && { echo "Could not reach the iPhone. Keep it unlocked and near, or use a cable."; exit 1; }
  sleep 8
done
# Whatever happens, the normal app goes back on.
trap 'exit 1' TERM INT
trap 'trap - TERM INT; ./install.sh > /dev/null 2>&1 && echo "The normal app is back." || echo "WARNING: run ios/install.sh, the test build is still on the phone."' EXIT
xcrun devicectl device process launch --console --terminate-existing --device "$phone" -- app.crosstown.crossroads -developer -bench 2>&1 | while read -r line; do
  [[ "$line" == *BENCH* || "$line" == *rror* ]] && echo "$line"
  [[ "$line" == *"BENCH done"* || "$line" == *"BENCH stopped"* ]] && break
done
