#!/bin/bash
# 맥: 설치 창(dmg)·설치한 앱(어둡게·밝게)·오프라인·새 버전 안내창을 찍는다 → shots/
set -x; mkdir -p shots; UD="$HOME/Library/Application Support/SharPrompt"; mkdir -p "$UD"
shot(){ screencapture -x "shots/mac-$1.png"; }
hdiutil attach "dist/SharPrompt-mac-$(uname -m | sed s/x86_64/x64/).dmg"; sleep 3; open /Volumes/SharPrompt*; sleep 5; shot 1-dmg
cp -R /Volumes/SharPrompt*/SharPrompt.app /Applications/; osascript -e 'tell application "Finder" to close every window' || true
for t in dark light; do
  echo "{\"source\":\"$t\",\"lang\":\"ko\"}" > "$UD/look.json"
  open -a /Applications/SharPrompt.app; sleep 3; shot "2-start-$t"; sleep 9; shot "3-app-$t"; pkill -x SharPrompt; sleep 2
done
SP_SITE=http://localhost:9 npx electron . & sleep 10; shot 4-offline; pkill -f Electron; sleep 2
node tools/qa-site.cjs dark & SP_SITE=http://localhost:8123 npx electron . & sleep 16; shot 5-update; pkill -f Electron
ls -la shots
