// 我的词库模块：独立存档（vocab.json），统一给「语音识别」和「翻译」使用。
// 来源：本机搜狗输入法用户词库（一键读取 + 每次启动自动同步）、搜狗备份 .bin、细胞词库 .scel、文本 .txt。
// 用法：1) sttTerms() 交给 Soniox / Deepgram 优先识别
//       2) hint(text, src) 给翻译：原文里出现的词 + 常用词写法 + 中文同音字纠错提示
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pinyin } = require('pinyin-pro');

const SOGOU_USER_DICT = path.join(os.homedir(), 'Library/Application Support/Sogou/InputMethod/SogouPY/sgim_gd_usr.bin');
const isCJK = (s) => /^[一-鿿]+$/.test(s);
const py = (s) => pinyin(s, { toneType: 'none', type: 'array' }).join('');

// ---------- 解析 ----------
// 搜狗用户词库 / 备份 .bin：每条是「拼音长度 + 拼音编号 + ? + 词长度 + 词（UTF-16LE）」
function parseSogouBin(b) {
  const out = []; const seen = new Set(); const n = b.length;
  let i = 0;
  while (i < n - 8) {
    const L = b[i] | (b[i + 1] << 8);
    if (L >= 4 && L <= 24 && L % 2 === 0 && i + 2 + L + 4 + L <= n) {
      let ok = true;
      for (let k = i + 2; k < i + 2 + L; k += 2) if ((b[k] | (b[k + 1] << 8)) >= 600) { ok = false; break; }
      if (ok) {
        const j = i + 2 + L + 2;
        const L2 = b[j] | (b[j + 1] << 8);
        if (L2 === L) {
          const w = b.slice(j + 2, j + 2 + L).toString('utf16le');
          if (w.length === L / 2 && isCJK(w)) {
            if (!seen.has(w)) { seen.add(w); out.push(w); }
            i = j + 2 + L;
            continue;
          }
        }
      }
    }
    i++;
  }
  return out;
}

// 细胞词库 .scel
function parseScel(buf) {
  const words = [];
  let pos = 0x2628;
  while (pos + 4 <= buf.length) {
    const same = buf.readUInt16LE(pos); pos += 2;
    const pyLen = buf.readUInt16LE(pos); pos += 2 + pyLen;
    if (!same || pos > buf.length) break;
    for (let i = 0; i < same && pos + 2 <= buf.length; i++) {
      const cLen = buf.readUInt16LE(pos); pos += 2;
      if (pos + cLen > buf.length) return words;
      words.push(buf.slice(pos, pos + cLen).toString('utf16le')); pos += cLen;
      const extLen = buf.readUInt16LE(pos); pos += 2 + extLen;
    }
  }
  return words;
}

function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');
  let zeros = 0; for (let i = 1; i < Math.min(buf.length, 400); i += 2) if (buf[i] === 0) zeros++;
  if (zeros > 80) return buf.toString('utf16le');
  const s = buf.toString('utf8');
  if (s.includes('�')) { try { return new TextDecoder('gb18030').decode(buf); } catch { /* ignore */ } }
  return s.replace(/^﻿/, '');
}

// 文本词库：用户词库导出、自定义短语（abc,1=内容）、一行一个词
function parseText(text) {
  const out = [];
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('#') || line.startsWith(';') || /^\[.*\]$/.test(line)) continue;
    const eq = line.match(/^[^=\s]+,\d+=(.+)$/);
    if (eq) { out.push(eq[1].trim()); continue; }
    const cjk = line.split(/[^一-鿿]+/).filter((w) => w.length >= 2 && w.length <= 12);
    if (cjk.length) { out.push(...cjk); continue; }
    if (line.length <= 30 && !line.includes("'") && !/^\d+$/.test(line)) out.push(line.split(/\t/)[0].trim());
  }
  return out;
}

function parseFile(file) {
  const buf = fs.readFileSync(file);
  const ext = path.extname(file).toLowerCase();
  if (ext === '.scel') return parseScel(buf);
  let words = ext === '.txt' ? [] : parseSogouBin(buf);
  if (words.length < 20) words = parseText(decodeText(buf));
  return words;
}

// ---------- 模块 ----------
class Vocab {
  constructor(dir) {
    this.file = path.join(dir, 'vocab.json');
    this.data = { enabled: true, autoSync: false, words: [], sources: [] };
    this.index = new Map();  // 无声调拼音 -> [词]
    this.load();
  }

  load() {
    try { this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { /* 第一次 */ }
    this.rebuild();
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data));
    this.rebuild();
  }

  rebuild() {
    this.index = new Map();
    for (const w of this.data.words) {
      if (w.length < 2 || w.length > 6 || !isCJK(w)) continue;
      const k = py(w);
      if (!this.index.has(k)) this.index.set(k, []);
      this.index.get(k).push(w);
    }
  }

  static sogouAvailable() { return fs.existsSync(SOGOU_USER_DICT); }

  merge(words, label) {
    const seen = new Set(this.data.words);
    const clean = words.map((w) => String(w).replace(/[\u0000-\u001f]/g, '').trim()).filter((w) => w.length >= 2 && w.length <= 30);
    const added = clean.filter((w) => !seen.has(w) && seen.add(w));
    this.data.words.push(...added);
    this.data.sources = [...this.data.sources.filter((s) => s.label !== label), { label, count: clean.length, at: new Date().toISOString() }];
    this.save();
    return { found: clean.length, added: added.length };
  }

  importSogouLocal() {
    if (!Vocab.sogouAvailable()) return { error: '这台 Mac 上没找到搜狗输入法的用户词库' };
    const r = this.merge(parseSogouBin(fs.readFileSync(SOGOU_USER_DICT)), '本机搜狗词库');
    this.data.autoSync = true; // 以后每次启动自动同步搜狗新学的词
    this.save();
    return r;
  }

  importFiles(files) {
    let found = 0, added = 0;
    for (const f of files) {
      const r = this.merge(parseFile(f), path.basename(f));
      found += r.found; added += r.added;
    }
    return { found, added };
  }

  autoSync() { if (this.data.autoSync && Vocab.sogouAvailable()) { try { this.importSogouLocal(); } catch { /* ignore */ } } }

  clear() { this.data = { ...this.data, words: [], sources: [], autoSync: false }; this.save(); }
  setEnabled(on) { this.data.enabled = !!on; this.save(); }

  stats() {
    return { enabled: this.data.enabled, autoSync: this.data.autoSync, total: this.data.words.length,
      sources: this.data.sources, sogouAvailable: Vocab.sogouAvailable(), sample: this.data.words.slice(0, 30) };
  }

  // 识别用：手填关键词优先，再加词库（限量）
  sttTerms(manual = [], max = 600, maxChars = 6000) {
    const list = this.data.enabled ? [...manual, ...this.data.words] : manual;
    const out = []; let chars = 0; const seen = new Set();
    for (const t of list) {
      if (seen.has(t)) continue;
      if (out.length >= max || chars + t.length > maxChars) break;
      seen.add(t); out.push(t); chars += t.length + 1;
    }
    return out;
  }

  // 中文里读音和词库某个词一样、字不一样的片段
  homophones(text) {
    const chars = [...text]; const used = new Set(); const out = [];
    const all = new Set(this.data.words);
    for (let len = 6; len >= 2; len--) {
      for (let i = 0; i + len <= chars.length; i++) {
        let free = true; for (let k = i; k < i + len; k++) if (used.has(k)) { free = false; break; }
        if (!free) continue;
        const s = chars.slice(i, i + len).join('');
        if (!isCJK(s) || all.has(s)) continue;
        const ws = this.index.get(py(s));
        if (ws && ws.length === 1 && ws[0] !== s) {
          out.push([s, ws[0]]);
          for (let k = i; k < i + len; k++) used.add(k);
        }
      }
    }
    return out.slice(0, 12);
  }

  // 翻译用提示
  hint(text, src) {
    if (!this.data.enabled || !this.data.words.length) return '';
    const parts = [];
    const hit = this.data.words.filter((w) => text.includes(w)).slice(0, 50);
    const list = [...new Set([...hit, ...this.data.words.slice(0, 200)])];
    parts.push(`【用户常用词】（来自搜狗词库，译文涉及这些人名/公司/术语时用这里的写法）：\n${list.join('、')}`);
    if (src === 'zh') {
      const hs = this.homophones(text);
      if (hs.length) parts.push(`注意：原文来自语音识别，可能把常用词听成了同音字。按用户词库，${hs.map(([a, b]) => `「${a}」可能是「${b}」`).join('、')}，语境说得通就按后者理解。`);
    }
    return parts.join('\n\n');
  }
}

module.exports = { Vocab, parseSogouBin, parseScel, parseText, SOGOU_USER_DICT };
