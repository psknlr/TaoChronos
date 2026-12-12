// Every page of the site in its sixteen languages (web/js/i18n.js; docs/adr/0040-…): run with the type checker's
// TypeScript installed (tools/typecheck: npm ci), whose parser finds every key the page looks up.  Fails, naming what
// is missing, when
//   * the chat page (web/index.html, web/js) — a key its scripts look up with T (T("…"), T`…${x}…`), a string of its
//     markup (text, title, aria-label, placeholder, alt, data-tip), or a string the English dictionary translates (the
//     ones looked up from data tables) — has no translation in one of the fifteen dictionaries besides its Chinese, or a
//     translation names a placeholder its key does not have;
//   * the console (rust/platform/console/public: console.js has Chinese and English, console-lang.js the other fourteen)
//     lacks a word in one of its languages, or drops or invents a {placeholder};
//   * about.html, attribution.html or developers.html lacks one of the sixteen <main data-lang>.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const ts = require("typescript");
const CODES = ["zh", "zh-Hant", "en", "fr", "es", "ru", "ar", "ms", "ja", "ko", "vi", "th", "hi", "sa", "he", "de"];
// what stays as written in every language: a book's title in its brackets, the language menu's own name for Chinese,
// the two bilingual brand lines of a figure; and the Chinese count units, looked up only on a Chinese page
const AS_WRITTEN = new Set(["《{0}》", "简", "中医古籍科学知识发现\nScientific Knowledge Discovery from Ancient TCM Texts",
  "面向复杂中医药与生物科学的计算知识发现\nComputational Knowledge Discovery for Complex TCM/Biological Sciences"]);
const CHINESE_ONLY = new Set(["亿", "万"]);
const problems = [];

// ---------------------------------------------------------------- the chat page: its scripts' keys
const keys = new Set();
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "vendor") walk(p); continue; }
    if (!/\.m?js$/.test(e.name) || /^i18n-/.test(e.name)) continue;
    const src = ts.createSourceFile(p, fs.readFileSync(p, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    (function visit(n) {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "T" && n.arguments[0]
        && (ts.isStringLiteral(n.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(n.arguments[0]))) keys.add(n.arguments[0].text);
      if (ts.isTaggedTemplateExpression(n) && ts.isIdentifier(n.tag) && n.tag.text === "T") {
        const t = n.template;
        keys.add(ts.isNoSubstitutionTemplateLiteral(t) ? t.text : t.head.text + t.templateSpans.map((s, i) => `{${i}}${s.literal.text}`).join(""));
      }
      ts.forEachChild(n, visit);
    })(src);
  }
})(path.join(ROOT, "web/js"));

// ---------------------------------------------------------------- the chat page: its markup's (i18n.js, translatePage)
{
  const page = fs.readFileSync(path.join(ROOT, "web/index.html"), "utf8")
    .replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const title = /<title>([^<]*)<\/title>/.exec(page)?.[1].trim();
  if (title) keys.add(title);
  for (const m of page.matchAll(/\s(?:title|aria-label|placeholder|alt|data-tip)="([^"]+)"/g)) keys.add(decode(m[1]));
  const body = page.slice(page.indexOf("<body"));
  for (const m of body.replace(/<[^>]+translate="no"[^>]*>[\s\S]*?<\/[a-z]+>/g, "").matchAll(/>([^<]+)</g)) {
    const k = decode(m[1].replace(/\s*\n\s*/g, "").trim());
    if (k && /[㐀-鿿]/.test(k)) keys.add(k);
  }
}
function decode(s) {
  return s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

const dict = async (code) => (await import(pathToFileURL(path.join(ROOT, `web/js/i18n-${code}.js`)).href)).default;
const en = await dict("en");
for (const k of Object.keys(en)) keys.add(k);
const marks = (s, re) => new Set(String(s).match(re) || []);
for (const code of CODES.slice(1)) {
  const d = await dict(code);
  const missing = [];
  for (const k of keys) {
    if (AS_WRITTEN.has(k) || (CHINESE_ONLY.has(k) && code !== "zh-Hant")) continue;
    const v = d[k];
    if (typeof v !== "string" || (!v.trim() && k.trim())) { missing.push(k); continue; }
    for (const p of marks(v, /\{\d+\}/g)) if (!marks(k, /\{\d+\}/g).has(p)) problems.push(`chat ${code}: ${JSON.stringify(k).slice(0, 70)} invents ${p}`);
  }
  if (missing.length) problems.push(`chat ${code}: ${missing.length} without a translation, e.g. ${missing.slice(0, 3).map((k) => JSON.stringify(k).slice(0, 50)).join(", ")}`);
}

// ---------------------------------------------------------------- the console
{
  const dir = path.join(ROOT, "rust/platform/console/public");
  const src = fs.readFileSync(path.join(dir, "console.js"), "utf8");
  const start = src.indexOf("const T = {");
  const T = new Function(`return ${src.slice(start + "const T = ".length, src.indexOf("\n};", start) + 2)}`)();
  const sandbox = {};
  new Function("globalThis", fs.readFileSync(path.join(dir, "console-lang.js"), "utf8"))(sandbox);
  Object.assign(T, sandbox.TC_CONSOLE_LANGS || {});
  const ids = Object.keys(T.zh);
  for (const code of CODES) {
    const table = T[code];
    if (!table) { problems.push(`console: no ${code}`); continue; }
    const missing = ids.filter((id) => typeof table[id] !== "string" || !table[id].trim());
    if (missing.length) problems.push(`console ${code}: ${missing.length} without a word, e.g. ${missing.slice(0, 4).join(", ")}`);
    for (const id of Object.keys(table)) {
      if (!ids.includes(id)) { problems.push(`console ${code}: ${id} is no word of the console's`); continue; }
      const have = marks(table[id], /\{\w+\}/g), want = marks(T.en[id], /\{\w+\}/g), may = new Set([...marks(T.zh[id], /\{\w+\}/g), ...want]);
      for (const p of have) if (!may.has(p)) problems.push(`console ${code}: ${id} invents ${p}`);
      for (const p of want) if (!have.has(p)) problems.push(`console ${code}: ${id} drops ${p}`);
    }
  }
}

// ---------------------------------------------------------------- the pages written whole in each language
for (const page of ["about.html", "attribution.html", "developers.html"]) {
  const text = fs.readFileSync(path.join(ROOT, "web", page), "utf8");
  const have = new Set([...text.matchAll(/<main data-lang="([^"]+)"/g)].map((m) => m[1]));
  const missing = CODES.filter((c) => !have.has(c));
  if (missing.length) problems.push(`${page}: no ${missing.join(", ")}`);
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`every page in ${CODES.length} languages: the chat page's ${keys.size} strings, the console's, about.html, attribution.html and developers.html`);
