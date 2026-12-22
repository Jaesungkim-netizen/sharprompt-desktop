#!/bin/bash
# 맥: 서명·공증한 dmg 가 인터넷에서 받은 것처럼 표시돼도(quarantine) 경고 없이 열리는지, 1.1.0(임시 서명)에서 바꿔 깔아도 키체인 암호 창이 안 뜨는지 본다.
set -euxo pipefail; A=$1; APP=/Applications/SharPrompt.app
alive(){ pgrep -x SharPrompt >/dev/null || { screencapture -x "shots/mac-$1-fail.png"; echo "::error::앱이 떠 있지 않음: $1"; exit 1; }; }
for z in arm64 x64; do rm -rf "/tmp/z-$z"; ditto -xk "dist/SharPrompt-mac-$z.zip" "/tmp/z-$z"; codesign -dvv "/tmp/z-$z/SharPrompt.app" 2>&1 | grep -E 'Authority|TeamIdentifier'; xcrun stapler validate "/tmp/z-$z/SharPrompt.app"; spctl -a -vv -t exec "/tmp/z-$z/SharPrompt.app"; done
pkill -x SharPrompt || true; hdiutil detach /Volumes/SharPrompt* || true
curl -fsSL -o /tmp/old.dmg "https://github.com/Jaesungkim-netizen/sharprompt-desktop/releases/download/v1.1.0/SharPrompt-mac-$A.dmg"
rm -rf "$APP"; hdiutil attach /tmp/old.dmg -mountpoint /tmp/m-old -nobrowse; ditto /tmp/m-old/SharPrompt.app "$APP"; hdiutil detach /tmp/m-old
open -a "$APP"; sleep 15; alive old; pkill -x SharPrompt; sleep 3
xattr -w com.apple.quarantine "0083;$(printf %x "$(date +%s)");Safari;" "dist/SharPrompt-mac-$A.dmg"
rm -rf "$APP"; hdiutil attach "dist/SharPrompt-mac-$A.dmg" -mountpoint /tmp/m-new -nobrowse; ditto /tmp/m-new/SharPrompt.app "$APP"; hdiutil detach /tmp/m-new
xattr -w com.apple.quarantine "0083;$(printf %x "$(date +%s)");Safari;" "$APP"; spctl -a -vv -t exec "$APP"
open -a "$APP" & sleep 20; screencapture -x shots/mac-14-signed-first-open.png
pgrep -lf 'SecurityAgent|CoreServicesUIAgent' || true
osascript -e 'tell application "System Events" to get {name, name of windows} of (every process whose background only is false)' || true
# 인터넷에서 받은 앱을 처음 열 때 뜨는 "열겠습니까?" 확인은 공증한 앱에도 나온다(정상). 확인을 마친 상태로 다시 연다.
pkill -x SharPrompt || true; sleep 2; xattr -dr com.apple.quarantine "$APP"; open -a "$APP"; sleep 12; alive signed; screencapture -x shots/mac-15-signed-run.png
pgrep -lf SecurityAgent || true; pkill -x SharPrompt; sleep 2
