# SharPrompt 데스크톱 앱

[SharPrompt](https://www.sharprompt.com) 를 맥·윈도우 앱으로 씁니다. 첨삭·슬라이드·기록·계정은 앱에서, 요금제·결제는 웹(기본 브라우저)에서 합니다.

## 내려받기

| 운영체제 | 파일 |
|---|---|
| macOS (Apple Silicon, M1 이상) | [SharPrompt-mac-arm64.dmg](https://github.com/Jaesungkim-netizen/sharprompt-desktop/releases/latest/download/SharPrompt-mac-arm64.dmg) |
| macOS (Intel) | [SharPrompt-mac-x64.dmg](https://github.com/Jaesungkim-netizen/sharprompt-desktop/releases/latest/download/SharPrompt-mac-x64.dmg) |
| Windows 10·11 (64비트) | [SharPrompt-win-x64.exe](https://github.com/Jaesungkim-netizen/sharprompt-desktop/releases/latest/download/SharPrompt-win-x64.exe) |

## 설치

- **macOS:** dmg 를 열고 SharPrompt 를 '응용 프로그램' 폴더로 끌어 놓습니다.
- **Windows:** exe 를 실행합니다. "Windows의 PC 보호" 창이 뜨면 '추가 정보' › '실행'을 누릅니다.

- **업데이트:** 1.2.0 부터 새 버전을 스스로 받습니다. 창 위쪽의 '새 버전' 버튼을 누르거나 앱을 끄면 바뀝니다. 1.1.0 이하는 한 번 직접 받아 설치해야 합니다.

## 화면 구조 (개발)

- 사이트 화면은 www.sharprompt.com 을 그대로 띄웁니다. 웹을 배포하면 앱도 같이 바뀝니다.
- 앱 안에 들어 있는 화면은 `ui/` 에 있습니다: 창 틀·시작 화면(`shell`), 오프라인(`offline`), 안내창(`dialog`). 색은 웹 `shared.css` 와 맞춥니다.
- 아이콘·설치 화면 그림은 `tools/make-assets.py` 로 만듭니다. PR 을 열면 `qa.yml` 이 맥·윈도우에서 설치·실행해 화면을 찍습니다.
- 맥 서명: `build/developer-id.cer`(공개 인증서, 2028-01-21 만료)와 저장소 Secrets `MAC_SIGN_KEY`·`APPLE_ID`·`APPLE_APP_SPECIFIC_PASSWORD` 를 `tools/mac-build.sh` 가 씁니다.
- 배포 순서: release 워크플로 실행 → 받기 링크와 `latest.yml`·`latest-mac.yml` 확인 → 웹 `desktop.json` 의 버전 올리기. 이 버전이 올라가야 설치된 앱이 업데이트를 받습니다.

설치·로그인 문의: contact@jcurvepartners.ai
