# 给 AI 编程助手的说明

Olá 翻译是一款 Mac 会议翻译软件，用 Electron 和 JavaScript 写成。产品信息看 [llms.txt](llms.txt)，全部说明在 [llms-full.txt](llms-full.txt)，编译和目录细节看[开发说明](docs/DEVELOPMENT.md)。

## 编译和测试

需要 Apple 芯片的 Mac 和 Node.js 22.12 或更新版本。

```bash
npm ci
npm run check                        # 打包前的检查
node tests/migrate-test.js
node tests/translate-limit-test.js
npm run dmg                          # 生成 dmg，在 dist/
```

另外两个测试 `speakers-test.js` 和 `creaduck-harness.js` 要先做准备，步骤见[开发说明](docs/DEVELOPMENT.md#测试)。

`./install-mac.sh` 会删掉并替换用户 `/Applications` 里的 Olá，还会重启程序坞。运行前先问用户。

## 目录

- `main.js`：主进程，管窗口、识别连接、翻译、纪要和记录
- `renderer/`：界面、收音、断句和说话人
- `lib/vocab.js`：词库
- `tests/`、`tools/`：测试和打包前检查

## 规则

- `lib/creaduck-*.js`、`renderer/creaduck-settings.*`、`lib/induction.js`、`lib/charter.js`、`lib/adslot-main.js` 和 `renderer/adslot.js` 是几款软件共用的副本，不要只在这里改。
- `NOTICE` 由 `npm run check` 生成，`legal/` 是统一的法律文件，都不要手改。
- 版本号同时写在 `package.json`、`package-lock.json` 和 `charter.json`，三处要一致。
- 说话人的名字和语言只属于当前这场会议，不要存进设置文件。
- 语音识别只用 Soniox 的模型。没有时要报错，不要悄悄换成别的。
- 测试和例子只用虚构的人名、公司和对话。
- 密钥、`config.json`、词库、会议记录和录音不进仓库。
- 修改版要遵守 [NOTICE](NOTICE)：保留署名，标明改过，换名称和图标。
- README 有 11 种语言：根目录 `README.md` 是英文，其余在 `docs/README.语言代码.md`。简体中文那份是内容准本，改了内容、版本号或校验值，其他 10 种要在同一次提交里一起改。
- 发布新版要一起更新 11 份 README、`docs/TUTORIAL.md`、`docs/FAQ.md`、`CHANGELOG.md` 和 `llms.txt`。`llms-full.txt`、`codemeta.json`、`CITATION.cff` 根据它们生成。
