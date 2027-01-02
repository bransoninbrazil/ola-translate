[English](../README.md) | [简体中文](README.zh-Hans.md) | [繁體中文](README.zh-Hant.md) | [Español](README.es.md) | [Português](README.pt.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

# Olá Translate (Olá 翻译)

Olá Translate는 회의를 실시간으로 번역하는 무료 오픈 소스 Mac 앱입니다. 포르투갈어, 중국어, 영어로 하는 말을 바로 받아 적고, 문장마다 나머지 두 언어로 번역해 세 언어를 나란히 보여 줍니다. 녹음과 회의록 작성도 할 수 있습니다.

**[gitmefive 스토어에서 Olá Translate 무료로 받기](https://store.creaduck.com/app/?id=com.creaduck.ola)**

[데모 영상 보기(영어, 1분 25초, 영상 속 앱 화면은 중국어)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-en.mp4)

[데모 영상 보기(중국어, 1분 35초)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-zh.mp4)

- **대상**: 포르투갈어, 중국어, 영어 사이에서 회의나 통화를 하는 분. 온라인과 대면 모두 사용할 수 있습니다.
- **시스템 요구 사항**: Apple Silicon Mac, macOS 13 이상. 통화 상대의 소리를 들으려면 macOS 14.2 이상이 필요합니다.
- **현재 버전**: 0.5.20.
- **화면 언어**: 현재는 중국어 간체만 지원.
- **비용**: 앱은 무료입니다. 음성 인식에는 CreaDuck 계정이 필요하며 크레딧을 사용합니다. 번역과 회의록도 기본적으로 크레딧을 쓰지만, 직접 사용하는 서비스로 바꿀 수 있습니다.
- **라이선스**: 소스 코드는 AGPL-3.0으로 공개되어 있습니다. 추가 저작자 표시 조건은 [NOTICE](../NOTICE)에 있습니다.
- **개발자**: gitmefive.

## 다운로드 및 설치

1. [gitmefive 스토어의 Olá Translate 페이지](https://store.creaduck.com/app/?id=com.creaduck.ola)에서 dmg 설치 파일을 받습니다. [GitHub Releases](https://github.com/bransoninbrazil/ola-translate/releases/latest)에도 같은 파일이 있습니다.
2. dmg를 열고 **Ola 翻译**을(를) ‘응용 프로그램’으로 드래그한 뒤 그곳에서 엽니다.
3. 설치 파일에는 Apple 서명과 공증이 없습니다. 처음 열 때 macOS가 차단하면 ‘시스템 설정 > 개인정보 보호 및 보안’에서 **그래도 열기**를 클릭하세요.

| 버전 | 크기 | SHA-256 |
|---|---|---|
| 0.5.20 | 131,981,433 바이트 | `4b96d931e51c7496850b4d1b78b448e77752bd2ab6d717a885fa5a01f4759e2d` |

## 주요 기능

- **세 언어 나란히 보기**: 포르투갈어, 중국어, 영어를 섞어 말해도 인식합니다. 원문과 두 번역을 세 열 또는 대화 형식으로 함께 보여 줍니다.
- **두 가지 소리 입력**: 통화 상대의 소리와 내 마이크를 동시에 듣거나 하나만 들을 수 있습니다.
- **말하는 사람 구분**: 자동으로 번호를 붙이고 이름을 바꿀 수 있습니다.
- **사람별 모국어 선택**: 세 언어 중 각자가 쓰는 언어를 고르고 모국어를 맨 앞에 둡니다. 그 언어에 맞춰 인식하며, 한 사람이 언어를 바꿔 말해도 인식합니다.
- **회의 배경, 키워드, 용어집**: 주제, 이름, 정해진 번역을 미리 적어 두면 인식과 번역에 참고합니다.
- **회의록**: 대화를 중국어 간체 회의록으로 정리합니다. 요점, 결정 사항, 할 일 표가 들어갑니다.
- **녹음과 텍스트 기록**: 내 컴퓨터에 저장되며 폴더를 바꿀 수 있습니다.
- **작은 막대**: ⌘J를 누르면 최신 문장만 보이는 얇은 막대로 줄어들고, 번역은 계속됩니다.

## 사용 전 알아둘 점

- 음성은 CreaDuck 중계 서비스와 음성 인식 제공업체로, 텍스트는 선택한 번역 서비스로 전송됩니다. 인터넷이 없으면 인식과 번역을 할 수 없습니다.
- 다른 사람의 말을 녹음하거나 받아 적기 전에 참석자 모두에게 알리고 동의를 받으세요.
- 번역과 회의록은 AI가 만들기 때문에 틀릴 수 있습니다. 금액, 날짜, 계약 내용은 다시 확인하세요.
- 번역은 포르투갈어, 중국어, 영어만 지원합니다.

## 문서

| 파일 | 대상 |
|---|---|
| [사용 안내](TUTORIAL.md)(중국어) | 처음 사용하는 분 |
| [자주 묻는 질문](FAQ.md)(중국어) | 비용, 권한, 개인정보, 문제 해결 |
| [변경 기록](../CHANGELOG.md)(중국어) | 버전별 변경 사항 |
| [llms.txt](../llms.txt) | AI 어시스턴트와 AI 검색용 요약 정보 |
| [llms-full.txt](../llms-full.txt) | AI 어시스턴트용, 모든 문서를 한 파일로 모음 |
| [AGENTS.md](../AGENTS.md)(중국어) | 빌드와 코드 수정 |

## 라이선스

AGPL-3.0: [LICENSE](../LICENSE), [NOTICE](../NOTICE)

문의: business@creaduck.com
