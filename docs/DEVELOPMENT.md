# Olá 翻译开发说明

给编译和修改代码的人看。普通用户请看[使用教程](TUTORIAL.md)。文中的路径都从仓库根目录算起。

## 需要什么

- Apple 芯片的 Mac。语音采集和打包都要在 Mac 上做。
- Node.js 22.12 或更新版本。
- 识别和翻译要登录 CreaDuck 账号。

## 编译和运行

```bash
git clone https://github.com/bransoninbrazil/ola-translate.git
cd ola-translate
npm ci
npm start          # 直接运行
npm run check      # 打包前的检查
npm run dist       # 生成 .app，在 dist/
npm run dmg        # 生成 dmg，在 dist/
```

用 `npm start` 运行时，macOS 会把麦克风和屏幕录音权限算在终端软件上，要给终端授权。

`npm run dist` 和 `npm run dmg` 会先跑 `npm run check`。检查会重新生成 `NOTICE`，核对版本号、软件标识和章程指纹，有一项不对就停。没有设置 `CDK_AI` 时会跳过 AI 目录检查，这不影响编译。

`./install-mac.sh` 会编译并直接装到“应用程序”。它会退出正在运行的 Olá，**删掉 `/Applications` 里的旧版再放新版**，还会把图标加进程序坞并重启程序坞。

## 测试

测试用假的服务器和数据，不联网，也不用账号。

```bash
node tests/migrate-test.js
node tests/translate-limit-test.js
```

`tests/speakers-test.js` 需要 jsdom，它不在依赖里。装在别处，再用 `NODE_PATH` 指过去：

```bash
npm install --prefix /tmp/ola-test jsdom
NODE_PATH=/tmp/ola-test/node_modules node tests/speakers-test.js
```

`tests/creaduck-harness.js` 要先启动假服务器，并传入仓库的完整路径。更新提示那几项只能在 Mac 上通过：

```bash
node tests/mock-server.js 8790      # 第一个终端
node tests/creaduck-harness.js "$PWD"   # 第二个终端
```

## 目录

| 位置 | 是什么 |
|---|---|
| `main.js` | 主进程：窗口、系统声音授权、语音识别连接、翻译、纪要和记录 |
| `preload.js` | 主进程和界面之间的接口 |
| `renderer/index.html`、`renderer/styles.css` | 界面和样式 |
| `renderer/renderer.js` | 收音、断句、说话人、去重和字幕 |
| `renderer/ola.js`、`renderer/marks.js` | 外观、提示、示例对话和图标 |
| `renderer/pcm-worklet.js` | 把声音转成 16 kHz PCM |
| `lib/vocab.js` | 词库：读取搜狗 `.bin`、`.scel` 和文本 |
| `lib/creaduck-*.js`、`renderer/creaduck-settings.*` | CreaDuckKit 1.13.0：登录、积分和模型 |
| `lib/induction.js` | Induction 1.1.2：让 CREADUCK-API 认出软件 |
| `lib/charter.js`、`charter.json` | Charter 1.2.2：署名、许可和第一次打开时的同意 |
| `lib/adslot-main.js`、`renderer/adslot.js` | Adslot 1.2.1：广告位，目前关着 |
| `legal/`、`NOTICE` | 法律文件和署名要求 |
| `creaduck-ai.json` | 软件用到哪些 AI |
| `tools/` | 打包前检查和去注释的脚本 |
| `tests/` | 测试 |

CreaDuckKit、Induction、Charter 和 Adslot 是几款软件共用的模块，请不要只在这里改。

## 工作过程

1. 界面取得系统声音和麦克风，每路声音各开一条识别连接。
2. 声音经 CreaDuck 中转站交给 Soniox 识别，返回文字、语言和说话人。
3. 界面按句子断行，去掉两路重复的话。
4. 每句连同前面几句、会议背景和术语表交给翻译模型，译文边出边显示。一句最多等 45 秒。
5. 一句定稿后写进本机的记录文件。

## 发布新版

1. 把 `package.json`、`package-lock.json` 和 `charter.json` 里的版本号改成一样的。
2. 运行上面的测试，再运行 `npm run dmg`。
3. 更新 README（版本、大小、SHA-256）、教程、常见问题、更新记录和 `llms.txt`。

## 本机文件

设置在 `~/Library/Application Support/Ola 翻译/`：`config.json` 是设置，`vocab.json` 是词库，`creaduck.key` 和 `endpoint-keys.bin` 是加密后的密钥。这些文件和会议记录都不要提交到仓库。

## 许可

AGPL-3.0，全文见 [LICENSE](../LICENSE)。发布修改版要遵守 [NOTICE](../NOTICE)：保留原作者署名，标明改过，并换一个名称和图标。
