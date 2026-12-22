#!/bin/bash
# 맥 설치 파일 만들기: tools/mac-build.sh <always|never> [electron-builder 옵션…]
# 저장소 Secrets 의 MAC_SIGN_KEY(개인키)와 build/developer-id.cer(공개 인증서)가 있으면 서명하고, 없으면 임시(ad-hoc) 서명으로 만든다.
# 서명한 빌드에만 macSigned 표시가 들어가고, 이 표시가 있어야 맥 앱이 스스로 업데이트한다(main.js SELF_UPDATE).
#   NOTARIZE=1 이면 Apple 공증까지 받는다(APPLE_ID·APPLE_APP_SPECIFIC_PASSWORD 필요). 공증이 있어야 처음 열 때 경고가 없다.
#   REQUIRE_SIGN=1 이면 서명 준비가 안 됐을 때 멈춘다.
set -euo pipefail
PUBLISH=$1; shift
export APPLE_TEAM_ID=JL9Y32ZR4L
CER=build/developer-id.cer
if [ -z "${MAC_SIGN_KEY:-}" ] || [ ! -f "$CER" ]; then
  [ "${REQUIRE_SIGN:-}" = 1 ] && { echo "::error::맥 서명 준비가 안 됐습니다 (MAC_SIGN_KEY 또는 $CER 없음)"; exit 1; }
  unset MAC_SIGN_KEY APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID
  # 임시 서명에는 hardened runtime 을 끈다(켜 두면 라이브러리 검증 때문에 앱이 안 열릴 수 있음)
  CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac --publish "$PUBLISH" -c.mac.identity=- -c.mac.hardenedRuntime=false "$@"
  exit
fi
umask 077
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
SSL=/usr/bin/openssl      # macOS 기본 openssl: 키체인이 읽을 수 있는 형식의 p12 를 만든다
printf '%s\n' "$MAC_SIGN_KEY" | tr -d '\r' > "$T/key.pem"; unset MAC_SIGN_KEY
$SSL x509 -inform DER -in "$CER" -out "$T/cert.pem"
[ "$($SSL x509 -in "$T/cert.pem" -noout -pubkey)" = "$($SSL rsa -in "$T/key.pem" -pubout 2>/dev/null)" ] || { echo "::error::MAC_SIGN_KEY 가 $CER 의 짝이 아닙니다"; exit 1; }
$SSL x509 -in "$T/cert.pem" -noout -checkend $((30*86400)) || echo "::warning::맥 서명 인증서가 30일 안에 끝납니다. 새로 발급해 주세요."
curl -fsSL https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer | $SSL x509 -inform DER -out "$T/ca.pem"
CSC_KEY_PASSWORD=$($SSL rand -hex 24); echo "::add-mask::$CSC_KEY_PASSWORD"; export CSC_KEY_PASSWORD
$SSL pkcs12 -export -inkey "$T/key.pem" -in "$T/cert.pem" -certfile "$T/ca.pem" -out "$T/sign.p12" -passout env:CSC_KEY_PASSWORD
rm "$T/key.pem"
export CSC_LINK="$T/sign.p12" CSC_FOR_PULL_REQUEST=true; unset CSC_IDENTITY_AUTO_DISCOVERY      # PR 점검(qa.yml)에서도 서명하게
N=false; [ "${NOTARIZE:-}" = 1 ] && N=true
npx electron-builder --mac --publish "$PUBLISH" -c.mac.notarize=$N -c.extraMetadata.macSigned=true "$@"
