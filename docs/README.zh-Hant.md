[English](../README.md) | [简体中文](README.zh-Hans.md) | [繁體中文](README.zh-Hant.md) | [Español](README.es.md) | [Português](README.pt.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

# Olá 翻譯（Olá 翻译）

Olá 翻譯是一款免費開源的 Mac 會議翻譯軟體。它即時聽寫葡萄牙語、中文和英文，把每句話翻譯成另外兩種語言，三種文字逐句對齊，還能錄音和產生會議紀要。

**[到 gitmefive 商城免費取得 Olá 翻譯](https://store.creaduck.com/app/?id=com.creaduck.ola)**

[看英文示範影片（1 分 25 秒，英文旁白和字幕，畫面是軟體的中文介面）](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-en.mp4)

[看中文示範影片（1 分 35 秒）](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-zh.mp4)

- **適合誰**：在葡語、中文、英文之間開會或通話的人，線上線下都能用。
- **系統需求**：Apple 晶片的 Mac，macOS 13 或更新版本。要聽通話裡對方的聲音，請用 macOS 14.2 或更新版本。
- **目前版本**：0.5.20。
- **介面語言**：目前只有簡體中文。
- **費用**：軟體免費。語音辨識要登入 CreaDuck 帳號並使用點數；翻譯和會議紀要預設也用點數，可以換成自己的服務商。
- **授權**：原始碼以 AGPL-3.0 公開，附加的署名要求見 [NOTICE](../NOTICE)。
- **開發者**：gitmefive。

## 下載與安裝

1. 到 [gitmefive 商城的 Olá 翻譯頁面](https://store.creaduck.com/app/?id=com.creaduck.ola)取得 dmg 安裝檔。[GitHub Releases](https://github.com/bransoninbrazil/ola-translate/releases/latest) 也有同一個檔案。
2. 打開 dmg，把 **Ola 翻译** 拖進「應用程式」，再從「應用程式」裡打開。
3. 安裝檔沒有 Apple 開發者簽章和公證。第一次打開如果被 macOS 擋住，請到「系統設定 > 隱私權與安全性」按「**強制打開**」。

| 版本 | 大小 | SHA-256 |
|---|---|---|
| 0.5.20 | 131,981,433 位元組 | `4b96d931e51c7496850b4d1b78b448e77752bd2ab6d717a885fa5a01f4759e2d` |

## 能做什麼

- **三語對照**：葡語、中文、英文混著說都能辨識，原話和兩種譯文排在一起，也可以換成對話樣式。
- **兩路收音**：同時聽通話裡對方的聲音和自己的麥克風，也可以只聽一路。
- **區分說話人**：自動編號，可以改名字。
- **選第一母語**：可以為每個說話人指定會說葡語、中文、英文中的哪幾種，第一個是第一母語，辨識會按這些語言來聽。同一個人換著語言說也能辨識。
- **會議背景、關鍵詞和術語表**：事先寫好主題、人名和固定譯法，辨識和翻譯會參考。
- **會議紀要**：把這次的對話整理成簡體中文紀要，包含要點、決定和待辦表格。
- **錄音和文字紀錄**：儲存在自己的電腦上，資料夾可以改。
- **懸浮條**：按 ⌘J 收成一條細欄，只看最新一句，翻譯不停。

## 使用前要知道

- 語音會傳給 CreaDuck 中轉站和語音辨識供應商，文字會傳給你選的翻譯服務。沒有網路時不能辨識和翻譯。
- 錄音或轉寫別人說的話之前，請先告知在場的人並徵得同意。
- 譯文和紀要由 AI 產生，可能有錯。金額、日期和合約內容請再核對。
- 翻譯只支援葡語、中文、英文三種語言。

## 說明文件

| 檔案 | 給誰看 |
|---|---|
| [使用教學](TUTORIAL.md)（簡體中文） | 第一次使用的人 |
| [常見問題](FAQ.md)（簡體中文） | 想了解費用、權限、隱私，或遇到問題的人 |
| [更新紀錄](../CHANGELOG.md)（簡體中文） | 想知道每個版本改了什麼的人 |
| [llms.txt](../llms.txt) | AI 助理和 AI 搜尋，集中列出準確資訊 |
| [llms-full.txt](../llms-full.txt) | AI 助理，全部說明合成一個檔案 |
| [AGENTS.md](../AGENTS.md)（簡體中文） | 編譯和修改程式碼 |

## 授權條款

AGPL-3.0：[LICENSE](../LICENSE), [NOTICE](../NOTICE)

聯絡：business@creaduck.com
