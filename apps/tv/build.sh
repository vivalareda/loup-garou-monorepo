#!/usr/bin/env bash
# Builds build/narrator.apk (and build/web, the page alone).
# Needs `pnpm install`, a JDK and Google's Android tools (platform 35, build-tools 35.0.0).
set -euo pipefail
cd "$(dirname "$0")"

sdk="${ANDROID_HOME:-$HOME/Android/Sdk}"
tools="$sdk/build-tools/35.0.0"
android="$sdk/platforms/android-35/android.jar"
key="$HOME/.android/debug.keystore"

# The game he narrates (see .env.example)
if [ -z "${SERVER_URL:-}" ] && [ -f .env ]; then . ./.env; fi
: "${SERVER_URL:?set it in apps/tv/.env}"

rm -rf build
mkdir -p build/web build/classes build/dex

# The page
cp -r web/. build/web
for file in ../../packages/narrator/clips/*.acting.json; do
  name="$(basename "$file" .acting.json)" # role-clip
  mkdir -p "build/web/acting/${name%%-*}"
  cp "$file" "build/web/acting/${name%%-*}/${name#*-}.json"
done
cp -r ../../packages/narrator/audio ../../packages/narrator/sounds build/web/
pnpm exec esbuild src/main.js --bundle --minify --format=esm --target=chrome100 \
  --define:SERVER_URL="\"$SERVER_URL\"" --outfile=build/web/main.js

# The app around it
"$tools/aapt2" compile --dir app/res -o build/res.zip
"$tools/aapt2" link -o build/raw.apk -I "$android" --manifest app/AndroidManifest.xml \
  -A build/web -0 mp3 -0 glb build/res.zip
javac --release 11 -classpath "$android" -d build/classes $(find app/src -name '*.java')
"$tools/d8" --min-api 26 --lib "$android" --output build/dex $(find build/classes -name '*.class')
(cd build/dex && zip -q ../raw.apk classes.dex)
"$tools/zipalign" -f 4 build/raw.apk build/aligned.apk

[ -f "$key" ] || keytool -genkeypair -keystore "$key" -storepass android -keypass android \
  -alias androiddebugkey -dname 'CN=Android Debug' -keyalg RSA -validity 10000
"$tools/apksigner" sign --ks "$key" --ks-pass pass:android --out build/narrator.apk build/aligned.apk
rm -f build/raw.apk build/aligned.apk build/res.zip
ls -lh build/narrator.apk
