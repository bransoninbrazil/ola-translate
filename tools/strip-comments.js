// 打包时用：把共用模块 JS 里的注释去掉（源码里的模块文件不动，仍和定版一样）。去掉后逐个词元比对，代码有任何不同就停
// 用法：node --expose-internals tools/strip-comments.js <打包用的临时文件夹>   只改这个文件夹里的文件
const fs = require('fs'), path = require('path');
const acorn = require('internal/deps/acorn/acorn/dist/acorn');   // Node 自带的解析器，不用另装
const dir = path.resolve(process.argv[2] || ''), src = path.join(__dirname, '..');
if (!process.argv[2] || fs.realpathSync(dir) === fs.realpathSync(src)) { console.error('✗ 要给一个临时文件夹，不能是源码文件夹'); process.exit(1); }
const FILES = ['lib/charter.js', 'lib/induction.js', 'lib/adslot-main.js', 'lib/creaduck-kit.js', 'lib/creaduck-hub.js', 'lib/creaduck-balance-alert.js', 'renderer/adslot.js', 'renderer/creaduck-settings.js'];
const opt = (o) => ({ ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowHashBang: true, ...o });
// 解析整个文件时顺便收词元：正则和模板字符串才不会认错。换行也算进去，免得影响自动补分号
const read = (code) => { const comments = [], tokens = []; acorn.parse(code, opt({ onComment: comments, onToken: tokens }));
  return { comments, tokens: tokens.map((t, i) => [t.type.label, code.slice(t.start, t.end), i > 0 && code.slice(tokens[i - 1].end, t.start).includes('\n')]) }; };
for (const f of FILES) {
  const p = path.join(dir, f), code = fs.readFileSync(p, 'utf8');
  if (code !== fs.readFileSync(path.join(src, f), 'utf8')) { console.error(`✗ ${f} 和源码不一样`); process.exit(1); }
  const a = read(code); let out = '', at = 0;
  for (const c of a.comments) { if (code.startsWith('#!', c.start)) continue; out += code.slice(at, c.start) + (code.slice(c.start, c.end).includes('\n') ? '\n' : ' '); at = c.end; }
  out = out + code.slice(at);
  const b = read(out);
  if (JSON.stringify(a.tokens) !== JSON.stringify(b.tokens) || b.comments.some((c) => !out.startsWith('#!', c.start))) { console.error(`✗ ${f} 去掉注释后代码变了，停下`); process.exit(1); }
  fs.writeFileSync(p, out); console.log(`✓ ${f}：去掉 ${a.comments.length} 处注释，${a.tokens.length} 个词元完全一样`);
}
