// 打包前的出厂检查：重新生成 NOTICE、章程指纹和法律文件，再跑 Charter 的检查，不通过就停。
// 用法：npm run check（npm run dist / dmg 会先自动跑）
// 法律文件默认用仓库里的 legal/；要换新版时用环境变量 LEGAL_DIR 指定来源，CDK_AI 指定 AI 目录检查工具（都可以不填）
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), at = (...p) => path.join(root, ...p);
const charter = require(at('lib/charter.js'));
const legalDir = process.env.LEGAL_DIR || at('legal');
const cdk = process.env.CDK_AI;

const c = JSON.parse(fs.readFileSync(at('charter.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(at('package.json'), 'utf8'));
fs.writeFileSync(at('NOTICE'), charter.notice(c));
if (process.env.LEGAL_DIR) {
  fs.rmSync(at('legal'), { recursive: true, force: true });
  charter.bundleLegal(c, legalDir, at('legal'));
}

const info = pkg.build.mac.extendInfo, sha = charter.fingerprint(c);
if (pkg.charterSha256 !== sha || info.CreaDuckCharterSHA256 !== sha) {
  pkg.charterSha256 = info.CreaDuckCharterSHA256 = sha;
  fs.writeFileSync(at('package.json'), JSON.stringify(pkg, null, 2) + '\n');
}
const warnings = [];
let errors = charter.validate(c, { root, legalDir, cdk, warnings });
// 没有指定 CDK_AI 时跳过这一项；官方打包时要指定
if (!cdk) { errors = errors.filter((e) => !/^找不到 CDK 的 creaduck-ai\.js/.test(e.message)); console.warn('! 没有指定 CDK_AI，跳过 AI 目录检查'); }
if (c.app.version !== pkg.version) errors.push({ message: `charter.json 的版本 ${c.app.version} 和 package.json 的 ${pkg.version} 不一致` });
if (c.app.id !== pkg.build.appId) errors.push({ message: `charter.json 的 app.id ${c.app.id} 和 appId ${pkg.build.appId} 不一致` });
// 章程只放一份，在 Contents/Resources（asar 外面），商城上架时从那里读
if (pkg.build.files.includes('charter.json') || !pkg.build.extraResources.includes('charter.json')) errors.push({ message: 'charter.json 要写在 build.extraResources 里，不能写在 build.files 里' });
// Info.plist 里的模块版本要和实际文件一致
const ver = (f) => (fs.readFileSync(at(f), 'utf8').match(/^\s*const VERSION = '([^']+)'/m) || [])[1];
for (const [key, f] of [['CreaDuckKit', 'lib/creaduck-kit.js'], ['CreaDuckInduction', 'lib/induction.js'], ['CreaDuckCharter', 'lib/charter.js'], ['CreaDuckAdslot', 'renderer/adslot.js']]) {
  if (info[key] !== ver(f)) errors.push({ message: `extendInfo.${key} 写的是 ${info[key]}，实际是 ${ver(f)}` });
}
warnings.forEach((w) => console.warn('! ' + w.message));
errors.forEach((e) => console.error('✗ ' + e.message));
if (errors.length) process.exit(1);
console.log(`✓ ${c.app.name} ${c.app.version} 出厂检查通过，章程指纹 ${sha}`);
