#!/bin/zsh
# Builds both games and the app around them. With an iPhone attached (or paired over Wi-Fi) and unlocked, it goes onto it.
#   ios/install.sh          build and install on the paired iPhone
#   ios/install.sh build    only build
set -euo pipefail
cd "$(dirname "$0")/.."
node tools/bake-phone.mjs
npm run build
# The app has the packed pictures, so the ordinary ones would only make it twice as big.
rm -rf dist/textures/*.jpg dist/textures/people dist/models/{street-kit,street-kit-lite,trees}.glb
cd ios
# The team comes from the developer certificate on this Mac, so it doesn't have to be written down anywhere.
export CROSSROADS_TEAM=$(security find-certificate -c "Apple Development" -p | openssl x509 -noout -subject -nameopt multiline | awk -F' = ' '/organizationalUnitName/ {print $2; exit}')
xcodegen generate --quiet
xcodebuild -project Crossroads.xcodeproj -scheme Crossroads -configuration Release -destination 'generic/platform=iOS' -derivedDataPath build -allowProvisioningUpdates -quiet build
app=build/Build/Products/Release-iphoneos/Crossroads.app
echo "Built ios/$app ($(du -sh $app | cut -f1))"
[[ "${1:-}" == build ]] && exit 0
phone=$(xcrun devicectl list devices 2>/dev/null | awk '/physical/ && /iPhone/' | grep -oE '[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}|[0-9A-F]{8}-[0-9A-F]{16}' | head -1)
[[ -z "$phone" ]] && { echo "No iPhone found. Unlock it, and connect it with a cable or the same Wi-Fi."; exit 1; }
# Over Wi-Fi the connection sometimes drops halfway.
for try in 1 2 3 4; do
  xcrun devicectl device install app --device "$phone" "$app" && break
  (( try == 4 )) && { echo "Could not reach the iPhone. Keep it unlocked and near, or use a cable."; exit 1; }
  sleep 8
done
echo "Crosstown is on the phone."
