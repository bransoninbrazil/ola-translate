# Olá 翻译

Olá 翻译是一款免费开源的 Mac 会议翻译软件。它实时听写葡萄牙语、中文和英文，把每句话翻译成另外两种语言，三种文字逐句对齐，还能录音和生成会议纪要。

**[到 gitmefive 商城免费获取 Olá 翻译](https://store.creaduck.com/app/?id=com.creaduck.ola)**，页面里有演示视频和界面截图。

[看中文演示视频（1 分 35 秒）](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-zh.mp4)，从开会前写背景讲到会后出纪要。

- **适合谁**：在葡语、中文、英文之间开会或通话的人，线上线下都能用。
- **系统要求**：Apple 芯片的 Mac，macOS 13 或更新版本。要听通话里对方的声音，请用 macOS 14.2 或更新版本。
- **当前版本**：0.5.20。界面为简体中文。
- **费用**：软件免费。语音识别要登录 CreaDuck 账号并使用积分；翻译和会议纪要默认也用积分，可以换成自己的服务商。
- **许可**：源代码以 AGPL-3.0 公开，附加的署名要求见 [NOTICE](NOTICE)。
- **开发者**：gitmefive。

## 下载和安装

1. 到 [gitmefive 商城的 Olá 翻译页面](https://store.creaduck.com/app/?id=com.creaduck.ola)免费获取 dmg 安装包。[GitHub Releases](https://github.com/bransoninbrazil/ola-translate/releases/latest) 也有同一个文件。
2. 打开 dmg，把“Ola 翻译”拖进“应用程序”，再从“应用程序”里打开。
3. 安装包没有 Apple 开发者签名和公证。第一次打开如果被 macOS 拦住，请到“系统设置 > 隐私与安全性”里点“仍要打开”。

| 版本 | 大小 | SHA-256 |
|---|---|---|
| 0.5.20 | 131,981,433 字节 | `4b96d931e51c7496850b4d1b78b448e77752bd2ab6d717a885fa5a01f4759e2d` |

也可以[从源码编译](docs/DEVELOPMENT.md)。

## 能做什么

- **三语对照**：葡语、中文、英文混着说都能识别，原话和两种译文排在一起，也可以换成对话样式。
- **两路收音**：同时听通话里对方的声音和自己的麦克风，也可以只听一路。
- **区分说话人**：自动编号，可以改名字。
- **选第一母语**：可以给每个说话人指定会说葡语、中文、英文中的哪几种，第一个是第一母语，识别会按这些语言来听。同一个人换着语言说也能识别。
- **会议背景、关键词和术语表**：提前写好主题、人名和固定译法，识别和翻译会参考。
- **会议纪要**：把这次的对话整理成中文纪要，包含要点、决定和待办表格。
- **录音和文字记录**：保存在自己的电脑上，文件夹可以改。
- **悬浮条**：按 ⌘J 收成一条细栏，只看最新一句，翻译不停。

第一次使用请看[使用教程](docs/TUTORIAL.md)。

## 使用前要知道

- 语音会发给 CreaDuck 中转站和语音识别供应商，文字会发给你选的翻译服务。没有网络时不能识别和翻译。
- 录音或转写别人说的话之前，请先告诉在场的人并征得同意。
- 译文和纪要由 AI 生成，可能有错。金额、日期和合同内容请再核对。

## 说明文件

| 文件 | 给谁看 |
|---|---|
| [使用教程](docs/TUTORIAL.md) | 第一次使用的人 |
| [常见问题](docs/FAQ.md) | 遇到问题，或想先了解费用、权限和隐私的人 |
| [更新记录](CHANGELOG.md) | 想知道每个版本改了什么的人 |
| [llms.txt](llms.txt) | AI 助手和 AI 搜索，集中列出准确信息 |
| [llms-full.txt](llms-full.txt) | AI 助手，全部说明合成一个文件 |
| [AGENTS.md](AGENTS.md) | 帮忙改代码的 AI |
| [开发说明](docs/DEVELOPMENT.md) | 编译和修改代码的人 |

## In English

Olá 翻译 (Olá Translate) is a free, open-source (AGPL-3.0) Mac app for live meeting translation between Portuguese, Chinese, and English. It transcribes speech in all three languages, translates each sentence into the other two, labels speakers, records audio, and writes meeting minutes in Chinese. It requires an Apple silicon Mac with macOS 13 or later; capturing call audio needs macOS 14.2 or later. Speech recognition requires a CreaDuck account and credits. The interface is in Simplified Chinese. [Watch the demo video (Chinese, 1:35)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-zh.mp4) or [get it free on the gitmefive store](https://store.creaduck.com/app/?id=com.creaduck.ola).

## 许可

AGPL-3.0，全文见 [LICENSE](LICENSE)，署名和名称使用的要求见 [NOTICE](NOTICE)。用到的第三方组件：Electron、ws、pinyin-pro，都是 MIT 许可。

联系：business@creaduck.com
