// @ts-check
// 小道 · 科研综述 — a review as its authors take it away (the proposal's §12): the manuscript (Markdown, Word, a page to
// print as PDF), its references (BibTeX, RIS), its evidence table (Excel), each with the disclosure of how it was
// made, what the verification found and what is left for its human authors.  Made in the browser: nothing is sent.

import { zip } from "../bytes.js";
import { LANG_NAMES } from "./config.js";
import { reference, referenceOrder, renderCitations, NUMBERED, citedIn } from "./styles.js";
import { DATABASES, textOfSection } from "./pipeline.js";
import { captionHead, flowOf, flowSVG, plan } from "./figures.js";
import { blocks } from "./outline.js";
import { releaseCheck } from "./release.js";
import { ERAS, eraLabel, harmonize, safetyNote, toxicIn } from "./classics.js";
import { possibleDuplicates } from "./evidence.js";

/** @typedef {import("./pipeline.js").ReviewState} ReviewState */
/** @typedef {import("./evidence.js").Evidence} Evidence */

/**
 * @typedef {object} Manuscript
 * @property {string} title
 * @property {string} abstract
 * @property {string[]} keywords
 * @property {{ key: string, number: string, heading: string, text: string }[]} sections
 * @property {import("./figures.js").Figure[]} figures  numbered, each placed after its section (`after`)
 * @property {import("./figures.js").Table[]} tables
 * @property {{ n: number, id: string, text: string }[]} references
 * @property {string[]} disclosure
 * @property {{ gate: string, severity: string, message: string }[]} issues
 * @property {Record<string, { status: string, checked: number, problems: string[] }>} gates
 * @property {string} language
 * @property {{ ok: boolean, leaks: import("./release.js").Leak[] }} release  the release gate over the manuscript as its reader reads it:
 *   while it fails, the manuscript's text is not exported
 * @property {{ section: string, heading: string, sentence: string, why: string[] }[]} withheld  the sentences the verification took out
 */

const CHINESE = (/** @type {string} */ lang) => lang === "zh" || lang === "zh-Hant";

/** What its authors are told of how it was made, in its language (Chinese, or English): its numbers the flow's (identified,
 * after deduplication, included), as the methods and Figure 1 state them.  @param {ReviewState} s @param {string} model */
export function disclosure(s, model) {
  const f = flowOf(s, DATABASES);
  const dbs = f.databases.map((x) => x.name);
  const withheld = (s.withheld || []).length;
  const passed = Object.values(s.gates).filter((g) => g.status === "pass").length;
  const gates = Object.keys(s.gates).length;
  const at = new Date(s.updated).toISOString().slice(0, 10);
  if (CHINESE(s.config.language)) {
    const t = s.config.language === "zh-Hant";
    return [
      t ? `人工智慧輔助聲明：本稿由道乃久「小道 · 科研綜述」（Taot Scientific Review）於 ${at} 生成初稿，所用模型：${model}。` : `人工智能辅助声明：本稿由道乃久“小道 · 科研综述”（Taot Scientific Review）于 ${at} 生成初稿，所用模型：${model}。`,
      t ? `文獻檢索：${dbs.join("、") || "（無）"}，共獲得紀錄 ${f.identified} 條（其中古籍語料 ${f.classical} 段），去重後 ${f.screened} 條，納入 ${f.included} 條。每一條引用均指向一次真實檢索返回的紀錄。`
        : `文献检索：${dbs.join("、") || "（无）"}，共获得记录 ${f.identified} 条（其中古籍语料 ${f.classical} 段），去重后 ${f.screened} 条，纳入 ${f.included} 条。每一条引用均指向一次真实检索返回的记录。`,
      t ? `核驗：${passed}/${gates} 項通過；${withheld} 句未能核實，已從正文移出，列於核驗報告。本文是 AI 輔助的敘述性檢索與綜述，並非系統綜述，未按 PRISMA 完成。`
        : `核验：${passed}/${gates} 项通过；${withheld} 句未能核实，已从正文移出，列于核验报告。本文是 AI 辅助的叙述性检索与综述，并非系统综述，未按 PRISMA 完成。`,
      t ? "投稿前須由作者逐條核對引文、數據與結論，並對全文負責。" : "投稿前须由作者逐条核对引文、数据与结论，并对全文负责。",
    ];
  }
  return [
    `AI-assistance disclosure: this draft was generated on ${at} by Taot Scientific Review (TaoChronos), with the model ${model}.`,
    `Literature: ${dbs.join(", ") || "none"} searched — ${f.identified} records identified (${f.classical} of them classical passages), ${f.screened} after deduplication, ${f.included} included. Every citation refers to a record a real search returned.`,
    `Verification: ${passed} of ${gates} gates passed; ${withheld} sentence(s) that could not be verified were withheld from the text and are listed in the verification report. This is an AI-assisted narrative search and review, not a systematic review, and was not conducted to PRISMA.`,
    "Its human authors must check every citation, number and conclusion before submission, and are responsible for the whole.",
  ];
}

/** The review as a manuscript: its citations written in its style, its references in their order.  @param {ReviewState} s
 * @param {string} model @returns {Manuscript} */
export function manuscriptOf(s, model = "") {
  const byId = new Map(Object.entries(s.evidence));
  const lang = s.config.language;
  const l = L(lang);
  const texts = s.sections.map((x) => textOfSection(s, x));
  // the references are the records the text cites, and only those (the tables list the same: R_table_sync)
  const cited = texts.flatMap(citedIn).filter((id, i, all) => all.indexOf(id) === i && byId.has(id));
  const order = referenceOrder(cited, byId, s.config.style);
  const numbers = new Map(order.map((id, i) => [id, i + 1]));
  const label = (/** @type {string} */ id) => (numbers.has(id) ? renderCitations(`[${id}]`, s.config.style, byId, numbers).replace(/^\((.*)\)$/, "$1") : "—");
  const { figures, tables } = plan(s, DATABASES, label);
  // a toxic herb the text names is given its safety note once, after the paragraphs of the section that first names it
  const noted = new Set();
  const sections = s.sections.map((x, i) => {
    const herbs = toxicIn(texts[i]).filter((h) => !noted.has(h));
    herbs.forEach((h) => noted.add(h));
    const notes = herbs.map((h) => safetyNote(h, lang)).filter(Boolean);
    const text = renderCitations(harmonize(texts[i], lang), s.config.style, byId, numbers) + (notes.length ? `\n\n${l.safety}${notes.join(" ")}` : "");
    return { key: x.key, number: `${i + 1}`, heading: harmonize(x.heading, lang), text };
  });
  const title = harmonize(s.title || s.config.topic, lang);
  const abstract = harmonize(s.abstract, lang);
  const keywords = s.keywords.map((k) => harmonize(k, lang));
  const references = order.map((id, i) => ({ n: i + 1, id, text: reference(/** @type {Evidence} */ (byId.get(id)), s.config.style) }));
  const release = releaseCheck([{ where: "title", text: title }, { where: "abstract", text: abstract }, { where: "keywords", text: keywords.join("; ") },
    ...sections.map((x) => ({ where: x.key, text: `${x.heading}\n${x.text}` })),
    ...[...figures, ...tables].map((x) => ({ where: x.id, text: [x.caption, ...(/** @type {any} */ (x).rows || []).map((/** @type {string[]} */ r) => r.join(" | "))].join("\n") })),
    ...references.map((r) => ({ where: `reference ${r.n}`, text: r.text }))]);
  return {
    title, abstract, keywords, sections, figures, tables, references,
    disclosure: disclosure(s, model || "—"),
    issues: s.issues,
    gates: s.gates,
    language: lang,
    release,
    withheld: s.withheld || [],
  };
}

/** @typedef {{ safety: string, abstract: string, keywords: string, references: string, disclosure: string, issues: string, gates: string,
 *   report: string, withheld: string, searches: string, classics: string, duplicates: string, possible: string, excluded: string, stop: string,
 *   colon: string, sep: string }} Labels  the manuscript's own headings (and its verification report's), and its punctuation: after the abstract's run-in
 *   heading (stop), after a label (colon), and between keywords (sep) */
/** @type {Readonly<Record<string, Labels>>} */
const LABELS = Object.freeze({
  en: { safety: "Safety note: ", abstract: "Abstract", keywords: "Keywords", references: "References", disclosure: "Disclosure", issues: "Unresolved issues for the authors",
    gates: "Verification record", report: "Verification report", withheld: "Sentences withheld from the text",
    searches: "Searches", classics: "The classical search", duplicates: "Duplicates removed", possible: "Possible duplicates, kept apart for the authors to decide", excluded: "Records excluded at screening", stop: ". ", colon: ": ", sep: "; " },
  zh: { safety: "安全提示：", abstract: "摘要", keywords: "关键词", references: "参考文献", disclosure: "声明", issues: "待作者处理的问题", gates: "核验记录", report: "核验报告", withheld: "从正文中移出的句子",
    searches: "检索记录", classics: "古籍检索", duplicates: "剔除的重复记录", possible: "可能重复、未合并的记录（待作者判定）", excluded: "筛选时排除的记录", stop: "：", colon: "：", sep: "；" },
  "zh-Hant": { safety: "安全提示：", abstract: "摘要", keywords: "關鍵詞", references: "參考文獻", disclosure: "聲明", issues: "待作者處理的問題", gates: "核驗記錄", report: "核驗報告", withheld: "從正文中移出的句子",
    searches: "檢索記錄", classics: "古籍檢索", duplicates: "剔除的重複記錄", possible: "可能重複、未合併的記錄（待作者判定）", excluded: "篩選時排除的記錄", stop: "：", colon: "：", sep: "；" },
  ja: { safety: "安全上の注意：", abstract: "要旨", keywords: "キーワード", references: "参考文献", disclosure: "開示", issues: "著者が対応すべき未解決の問題", gates: "検証記録", report: "検証報告", withheld: "本文から外した文",
    searches: "検索記録", classics: "古典籍の検索", duplicates: "除いた重複記録", possible: "重複の可能性があり、統合していない記録（著者が判断）", excluded: "スクリーニングで除外した記録", stop: "：", colon: "：", sep: "、" },
  ko: { safety: "안전 주의: ", abstract: "초록", keywords: "키워드", references: "참고문헌", disclosure: "고지 사항", issues: "저자가 해결해야 할 문제", gates: "검증 기록", report: "검증 보고서", withheld: "본문에서 뺀 문장",
    searches: "검색 기록", classics: "고전 문헌 검색", duplicates: "제거한 중복 기록", possible: "중복 가능성이 있으나 병합하지 않은 기록(저자 판단)", excluded: "선별에서 제외한 기록", stop: ": ", colon: ": ", sep: ", " },
  fr: { safety: "Note de sécurité\u00a0: ", abstract: "Résumé", keywords: "Mots-clés", references: "Références", disclosure: "Déclaration", issues: "Problèmes non résolus, à traiter par les auteurs",
    gates: "Registre de vérification", report: "Rapport de vérification", withheld: "Phrases retirées du texte",
    searches: "Recherches", classics: "La recherche dans les textes classiques", duplicates: "Doublons retirés", possible: "Doublons possibles, non fusionnés (à trancher par les auteurs)", excluded: "Références exclues à la sélection",
    stop: ". ", colon: "\u00a0: ", sep: "\u00a0; " },
  de: { safety: "Sicherheitshinweis: ", abstract: "Zusammenfassung", keywords: "Schlüsselwörter", references: "Literatur", disclosure: "Erklärung", issues: "Offene Punkte für die Autorinnen und Autoren",
    gates: "Prüfprotokoll", report: "Prüfbericht", withheld: "Aus dem Text genommene Sätze",
    searches: "Recherchen", classics: "Die Recherche in den klassischen Texten", duplicates: "Entfernte Dubletten", possible: "Mögliche Dubletten, nicht zusammengeführt (von den Autorinnen und Autoren zu entscheiden)", excluded: "Beim Screening ausgeschlossene Datensätze",
    stop: ". ", colon: ": ", sep: "; " },
  es: { safety: "Nota de seguridad: ", abstract: "Resumen", keywords: "Palabras clave", references: "Referencias", disclosure: "Declaración", issues: "Problemas pendientes para los autores",
    gates: "Registro de verificación", report: "Informe de verificación", withheld: "Frases retiradas del texto",
    searches: "Búsquedas", classics: "La búsqueda en los textos clásicos", duplicates: "Duplicados eliminados", possible: "Posibles duplicados, no fusionados (a decidir por los autores)", excluded: "Registros excluidos en el cribado",
    stop: ". ", colon: ": ", sep: "; " },
  ru: { safety: "Примечание о безопасности: ", abstract: "Аннотация", keywords: "Ключевые слова", references: "Список литературы", disclosure: "Заявление", issues: "Нерешённые вопросы для авторов",
    gates: "Протокол проверки", report: "Отчёт о проверке", withheld: "Предложения, изъятые из текста",
    searches: "Поиски", classics: "Поиск по классическим текстам", duplicates: "Удалённые дубликаты", possible: "Возможные дубликаты, не объединённые (решают авторы)", excluded: "Записи, исключённые при отборе",
    stop: ". ", colon: ": ", sep: "; " },
});
/** The manuscript's own headings and punctuation, in its language (its disclosure is in Chinese, or else English).  @param {string} lang @returns {Labels} */
export const labelsFor = (lang) => L(lang);
const L = (/** @type {string} */ lang) => LABELS[lang] || LABELS.en;

/** A section's blocks, its subheadings numbered within it (2.1, 2.2 …).  @param {{ number: string, text: string }} sec */
export function parts(sec) {
  let k = 0;
  return blocks(sec.text).map((b) => (b.kind === "heading" ? { ...b, number: `${sec.number}.${++k}` } : { ...b, number: "" }));
}

/** The figures and the tables placed after a section, the figures first.  @param {Manuscript} m @param {string} key
 * @returns {(import("./figures.js").Figure | import("./figures.js").Table)[]} */
export const placed = (m, key) => [...m.figures.filter((f) => f.after === key), ...m.tables.filter((t) => t.after === key)];

/** A figure's SVG: the flow diagram's drawn here; a chart's drawn by the page (../chart.js), given.  @param {any} f @param {string} lang @param {string} [given] */
export const figureSVG = (f, lang, given) => (f.flow ? flowSVG(f.flow, lang).svg : given || "");

/** UTF-8 text as base64 (for a data: URL), the same in a browser and in Node.  @param {string} text */
export function base64(text) {
  const bytes = new TextEncoder().encode(text);
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += A[(n >> 18) & 63] + A[(n >> 12) & 63] + (i + 1 < bytes.length ? A[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? A[n & 63] : "=");
  }
  return out;
}

const cell = (/** @type {unknown} */ v) => String(v ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
/** A table in Markdown, its caption above it.  @param {any} t @param {string} lang */
function tableMarkdown(t, lang) {
  return [`**${captionHead("table", t.n, lang)}** ${t.caption}`, "", `| ${t.head.map(cell).join(" | ")} |`, `|${t.head.map(() => "---").join("|")}|`,
    ...t.rows.map((/** @type {string[]} */ r) => `| ${r.map(cell).join(" | ")} |`)];
}
/** A figure in Markdown: its drawing (a data: URL of its SVG) and its caption under it — or, with no drawing, its data.
 * @param {any} f @param {string} lang @param {string} [given] */
function figureMarkdown(f, lang, given) {
  const svg = figureSVG(f, lang, given);
  const head = `*${captionHead("figure", f.n, lang)}* ${f.caption}`;
  if (svg) return [`![${captionHead("figure", f.n, lang)} ${f.caption}](data:image/svg+xml;base64,${base64(svg)})`, "", head];
  const cols = f.spec?.columns || [];
  return [head, "", `| ${cols.map((/** @type {any} */ c) => cell(c.label)).join(" | ")} |`, `|${cols.map(() => "---").join("|")}|`,
    ...(f.spec?.rows || []).map((/** @type {any} */ r) => `| ${cols.map((/** @type {any} */ c) => cell(r[c.key])).join(" | ")} |`)];
}

/** @param {Manuscript} m @param {ReviewState} s @param {Record<string, string>} [rendered] the charts' SVGs, by figure id (the page draws them) */
export function markdown(m, s, rendered = {}) {
  const l = L(m.language);
  // a space after the bold's close whatever the language: CommonMark ends ** after punctuation only before a space or punctuation
  const out = [`# ${m.title}`, "", `**${l.abstract}${l.stop.trimEnd()}** ${m.abstract}`, "", `**${l.keywords}${l.colon.trimEnd()}** ${m.keywords.join(l.sep)}`, ""];
  for (const x of m.sections) {
    out.push(`## ${x.number}. ${x.heading}`, "");
    for (const b of parts(x)) out.push(b.kind === "heading" ? `### ${b.number} ${b.text}` : b.text, "");
    for (const f of placed(m, x.key)) out.push(...(f.kind === "table" ? tableMarkdown(f, m.language) : figureMarkdown(f, m.language, rendered[f.id])), "");
  }
  out.push(`## ${l.references}`, "");
  for (const r of m.references) out.push(NUMBERED.has(s.config.style) ? `${r.n}. ${r.text}` : `- ${r.text}`);
  out.push("", `## ${l.disclosure}`, "", ...m.disclosure.flatMap((p) => [p, ""]));
  return out.join("\n");
}

/**
 * The review's verification, apart from its manuscript (which never holds it: release.js): what each gate checked and
 * found, the release check, the sentences withheld from the text and why, and what is left for the authors — the audit's
 * record, where the records stand by the ids the review knows them by.  Markdown.  @param {Manuscript} m @param {ReviewState} s
 */
export function verificationReport(m, s) {
  const l = L(m.language);
  const cellOf = (/** @type {string} */ x) => x.replace(/\|/g, "\\|").replace(/\s+/g, " ");
  const out = [`# ${l.report}: ${m.title || s.config.topic}`, "", `## ${l.gates}`, "", "| Gate | Status | Checked | Problems |", "|---|---|---:|---|",
    ...Object.entries(m.gates).map(([g, r]) => `| ${g} | ${r.status} | ${r.checked} | ${cellOf(r.problems.slice(0, 3).join("; "))} |`),
    `| release | ${m.release.ok ? "pass" : "fail"} | ${m.sections.length + m.references.length + 3} | ${cellOf(m.release.leaks.slice(0, 3).map((x) => `${x.kind} (${x.where}): ${x.excerpt}`).join("; "))} |`, ""];
  // the audit of the flow's numbers: every search and what it found, the classical search, the duplicates, the exclusions
  const searches = s.searches || [];
  if (searches.length) out.push(`## ${l.searches}`, "", "| Source | Query | Status | Found |", "|---|---|---|---:|",
    ...searches.map((q) => `| ${q.source === "corpus" ? "classics (TaoChronos corpus)" : q.kind === "citations" ? `${q.source} (citations)` : q.source} | ${cellOf(q.query)} `
      + `| ${cellOf(q.status)} | ${q.count} |`), "");
  const c = s.classics;
  if (c?.done) out.push(`## ${l.classics}`, "", "| Item | Value |", "|---|---|",
    `| Names searched (${c.via === "bridge.reverse" ? "the protocol's, and the bridge's 今病溯古" : "the protocol's"}) | ${cellOf(c.names.join(", ")) || "—"} |`,
    `| Passages found · selected · ranked below the selection | ${c.found} · ${c.kept} · ${c.ranked} |`,
    ...ERAS.map((e) => `| ${eraLabel(e.key, m.language)}: found · selected | ${c.eras?.[e.key]?.found ?? 0} · ${c.eras?.[e.key]?.kept ?? 0} |`),
    `| Read whole before screening | ${c.read} |`,
    `| Secondary quotations · traced to the passage they quote | ${c.quotations} · ${c.traced} |`,
    `| Runtime calls | ${c.calls} |`, "");
  const duplicates = (s.duplicates || []).filter((d) => d.dropped);
  if (duplicates.length) out.push(`## ${l.duplicates}`, "", ...duplicates.map((d) => `- ${d.dropped} → ${d.kept} (${d.why})`
    + (d.conflict ? ` — **to be confirmed by a person**: ${d.conflict}` : "")), "");
  // records kept apart that may be one work: never merged on a guess, listed for the authors
  const possible = possibleDuplicates((s.order || []).map((id) => s.evidence[id]).filter(Boolean));
  if (possible.length) out.push(`## ${l.possible}`, "", ...possible.map((x) => `- ${x.a.evidence_id} · ${x.b.evidence_id}: ${x.why}`
    + ` (${[x.a, x.b].map((r) => s.screening?.[/** @type {string} */ (r.evidence_id)]?.decision || "not screened").join(" · ")})`), "");
  const excluded = (s.order || []).filter((id) => s.screening?.[id]?.decision === "exclude" && s.evidence[id]);
  if (excluded.length) out.push(`## ${l.excluded}`, "", "| Record | Identifier | Title | Reason | By |", "|---|---|---|---|---|",
    ...excluded.map((id) => {
      const r = s.evidence[id];
      const ids = [["passage", r.identifiers.passage_id], ["doi", r.identifiers.doi], ["pmid", r.identifiers.pmid]].filter(([, v]) => v).map(([k, v]) => `${k}:${v}`);
      return `| ${id} | ${cellOf(ids.join(", ")) || "—"} | ${cellOf(r.title || "")} | ${cellOf(s.screening[id].reason || "")} | ${s.screening[id].by || ""} |`;
    }), "");
  if (m.withheld.length) out.push(`## ${l.withheld}`, "", ...m.withheld.map((w) => `- ${w.heading}: “${w.sentence}” — ${w.why.join("; ")}`), "");
  if (m.issues.length) {
    // one line an issue, however many sentences raised it
    /** @type {Map<string, number>} */
    const lines = new Map();
    for (const i of m.issues) { const line = `- **${i.gate}** (${i.severity}): ${i.message}`; lines.set(line, (lines.get(line) || 0) + 1); }
    out.push(`## ${l.issues}`, "", ...[...lines].map(([line, n]) => (n > 1 ? `${line} (×${n})` : line)), "");
  }
  return out.join("\n");
}

// ------------------------------------------------------------------ references, for a reference manager
const bibEscape = (/** @type {string} */ s) => String(s ?? "").replace(/[\\{}]/g, (c) => `\\${c}`).replace(/[%&#$_]/g, (c) => `\\${c}`);
/** @param {Evidence} r */
function bibKey(r) {
  const who = (r.authors[0]?.family || r.title || "ref").normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "").slice(0, 20) || "ref";
  return `${who}${r.publication_year ?? ""}_${String(r.evidence_id || "").slice(3)}`;
}

/** The cited records as BibTeX.  @param {Evidence[]} records */
export function bibtex(records) {
  return records.map((r) => {
    const kind = r.source_type === "classical_text" || r.source_type === "book" ? "book" : r.source_type === "preprint" ? "misc" : "article";
    const f = [
      ["title", r.title], ["author", r.authors.map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join(" and ")],
      ["year", r.publication_year], [kind === "article" ? "journal" : "publisher", r.journal], ["volume", r.volume], ["number", r.issue], ["pages", r.pages],
      ["doi", r.identifiers.doi], ["pmid", r.identifiers.pmid], ["note", r.source_type === "classical_text" ? [r.dynasty, /** @type {any} */ (r).edition].filter(Boolean).join("; ") || null : null],
    ].filter(([, v]) => v !== null && v !== undefined && v !== "");
    return `@${kind}{${bibKey(r)},\n${f.map(([k, v]) => `  ${k} = {${bibEscape(String(v))}}`).join(",\n")}\n}`;
  }).join("\n\n") + "\n";
}

/** The cited records as RIS.  @param {Evidence[]} records */
export function ris(records) {
  return records.map((r) => {
    const ty = r.source_type === "classical_text" ? "ANCIENT" : r.source_type === "book" ? "BOOK" : r.source_type === "preprint" ? "UNPB" : "JOUR";
    const lines = [`TY  - ${ty}`, `TI  - ${r.title || ""}`, ...r.authors.map((a) => `AU  - ${a.family}${a.given ? `, ${a.given}` : ""}`)];
    if (r.publication_year) lines.push(`PY  - ${r.publication_year}`);
    if (r.journal) lines.push(`JO  - ${r.journal}`);
    if (r.volume) lines.push(`VL  - ${r.volume}`);
    if (r.issue) lines.push(`IS  - ${r.issue}`);
    if (r.pages) lines.push(`SP  - ${r.pages}`);
    if (r.identifiers.doi) lines.push(`DO  - ${r.identifiers.doi}`);
    if (r.identifiers.pmid) lines.push(`AN  - PMID:${r.identifiers.pmid}`);
    if (r.source_type === "classical_text" && (r.dynasty || /** @type {any} */ (r).edition)) lines.push(`N1  - ${[r.dynasty, /** @type {any} */ (r).edition].filter(Boolean).join("; ")}`);
    if (r.abstract && r.source_type !== "classical_text") lines.push(`AB  - ${r.abstract.replace(/\s+/g, " ")}`);
    lines.push("ER  - ");
    return lines.join("\r\n");
  }).join("\r\n") + "\r\n";
}

/** The cited records, in reference order.  @param {Manuscript} m @param {ReviewState} s @returns {Evidence[]} */
export const referencesOf = (m, s) => m.references.map((r) => s.evidence[r.id]).filter(Boolean);

// ------------------------------------------------------------------ Word
const x = (/** @type {unknown} */ s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, ""); // eslint-disable-line no-control-regex
const EMU = 914400; // an inch
/** A three-line table (a rule above, under the header, below), its caption above it.  @param {any} t @param {string} lang */
function tableXML(t, lang) {
  const rule = (/** @type {string} */ side, sz = 8) => `<w:${side} w:val="single" w:sz="${sz}" w:space="0" w:color="000000"/>`;
  const run = (/** @type {string} */ text, bold = false) => `<w:r><w:rPr>${bold ? "<w:b/>" : ""}<w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${x(text)}</w:t></w:r>`;
  const tc = (/** @type {string} */ text, head = false) => `<w:tc><w:tcPr>${head ? `<w:tcBorders>${rule("bottom", 6)}</w:tcBorders>` : ""}</w:tcPr><w:p><w:pPr><w:spacing w:after="0" w:line="260" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>${run(text, head)}</w:p></w:tc>`;
  return `${p(`${captionHead("table", t.n, lang)} ${t.caption}`, "Caption")}<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${rule("top", 12)}${rule("bottom", 12)}</w:tblBorders><w:tblLayout w:type="autofit"/></w:tblPr>`
    + `<w:tr><w:trPr><w:tblHeader/></w:trPr>${t.head.map((/** @type {string} */ h) => tc(h, true)).join("")}</w:tr>`
    + t.rows.map((/** @type {string[]} */ r) => `<w:tr>${r.map((c) => tc(c)).join("")}</w:tr>`).join("") + `</w:tbl>${p("")}`;
}
/** A figure: its picture (a PNG the page drew) at the text's width, its caption under it.  @param {any} f @param {string} lang
 * @param {{ rid: string, id: number, width: number, height: number } | undefined} img */
function figureXML(f, lang, img) {
  const caption = p(`${captionHead("figure", f.n, lang)} ${f.caption}`, "Caption");
  if (!img) {
    // no picture to embed: the figure's data, as a table
    const cols = f.spec?.columns || [];
    return caption + (cols.length ? tableXML({ n: f.n, caption: "", head: cols.map((/** @type {any} */ c) => String(c.label)), rows: (f.spec?.rows || []).map((/** @type {any} */ r) => cols.map((/** @type {any} */ c) => String(r[c.key] ?? ""))) }, lang).replace(/^<w:p>.*?<\/w:p>/, "") : "");
  }
  const cx = Math.round(6 * EMU), cy = Math.round((cx * img.height) / img.width);
  return `<w:p><w:pPr><w:keepNext/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${img.id}" name="${x(captionHead("figure", f.n, lang))}"/>`
    + `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>`
    + `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">`
    + `<pic:nvPicPr><pic:cNvPr id="${img.id}" name="figure${f.n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${img.rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>${caption}`;
}

const p = (/** @type {string} */ text, style = "", bold = false) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${x(text)}</w:t></w:r></w:p>`;
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="SimSun" w:cs="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:jc w:val="both"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="320"/></w:pPr><w:rPr><w:b/><w:sz w:val="34"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="120"/><w:jc w:val="left"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="100"/><w:jc w:val="left"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="25"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="80" w:after="200"/><w:jc w:val="left"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Reference"><w:name w:val="Reference"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="480" w:hanging="480"/><w:jc w:val="left"/></w:pPr><w:rPr><w:sz w:val="21"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Note"><w:name w:val="Note"/><w:basedOn w:val="Normal"/><w:rPr><w:sz w:val="20"/><w:color w:val="555555"/></w:rPr></w:style>
</w:styles>`;

/**
 * The manuscript as a Word document (.docx): its subheadings as Heading 2, its tables as Word's own (three rules), its
 * figures as the pictures the page drew of them.
 * @param {Manuscript} m @param {ReviewState} s @param {Record<string, { png: Uint8Array, width: number, height: number }>} [images] by figure id
 * @returns {Uint8Array}
 */
export function docx(m, s, images = {}) {
  const l = L(m.language);
  /** @type {{ name: string, data: Uint8Array }[]} */
  const media = [];
  /** @type {string[]} */
  const rels = [];
  const body = [p(m.title, "Title"), p(l.abstract, "Heading1"), p(m.abstract), p(`${l.keywords}${l.colon}${m.keywords.join(l.sep)}`, "", true)];
  for (const sec of m.sections) {
    body.push(p(`${sec.number}. ${sec.heading}`, "Heading1"));
    for (const b of parts(sec)) body.push(b.kind === "heading" ? p(`${b.number} ${b.text}`, "Heading2") : p(b.text));
    for (const f of placed(m, sec.key)) {
      if (f.kind === "table") { body.push(tableXML(f, m.language)); continue; }
      const img = images[f.id];
      let ref;
      if (img?.png?.length) {
        const rid = `rIdImg${media.length + 1}`;
        media.push({ name: `word/media/figure${f.n}.png`, data: img.png });
        rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/figure${f.n}.png"/>`);
        ref = { rid, id: 100 + f.n, width: img.width, height: img.height };
      }
      body.push(figureXML(f, m.language, ref));
    }
  }
  body.push(p(l.references, "Heading1"));
  for (const r of m.references) body.push(p(NUMBERED.has(s.config.style) ? `${r.n}. ${r.text}` : r.text, "Reference"));
  body.push(p(l.disclosure, "Heading1"), ...m.disclosure.map((t) => p(t, "Note")));
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body.join("")}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zip([
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: "word/_rels/document.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${rels.join("")}</Relationships>` },
    { name: "word/document.xml", data: document },
    { name: "word/styles.xml", data: STYLES },
    ...media,
  ]);
}

// ------------------------------------------------------------------ the evidence table
/** Every record found, with what became of it: the evidence table (the supplementary record).  @param {ReviewState} s */
export function evidenceRows(s) {
  const head = ["evidence_id", "decision", "reason", "source_type", "title", "authors", "year", "journal", "doi", "pmid", "pmcid", "passage_id", "study_design",
    "population", "sample_size", "findings (in the source's words)", "limitations", "full_text_read", "metadata_verified", "retraction_status", "verification_status", "found_in",
    "period", "passage_period", "edition", "quotes", "found_via"];
  const rows = s.order.map((id) => {
    const r = s.evidence[id];
    const sc = s.screening[id] || { decision: "", reason: "" };
    return [id, sc.decision, sc.reason, r.source_type, r.title, r.authors.map((a) => `${a.family}${a.given ? ` ${a.given}` : ""}`).join("; "), r.publication_year, r.journal,
      r.identifiers.doi, r.identifiers.pmid, r.identifiers.pmcid, r.identifiers.passage_id, r.study_design, r.research_population, r.sample_size,
      r.key_findings.map((f) => `"${f.quote}"${f.match === "approximate" ? " (approximate: its spacing differs from the source's — to be confirmed)" : ""}`).join(" | "), r.limitations.join(" | "), r.full_text_access ? "yes" : "no", r.metadata_verified ? "yes" : "no",
      r.retraction_status, r.verification_status, r.source_locations.map((l) => l.source).join(", "),
      // a classical passage: its book's period (and country), its own where later (a commentary's), the edition it was read
      // in, the work it quotes, the other names it was found under
      ...(r.source_type === "classical_text" ? [r.dynasty || "", /** @type {any} */ (r).passage_dynasty || "", /** @type {any} */ (r).edition || "",
        /** @type {any} */ (r).quotes || "", (/** @type {any} */ (r).via || []).join(", ")] : ["", "", "", "", ""])];
  });
  return [head, ...rows];
}

/** A cell as a sheet takes it: a formula's first character defused.  @param {unknown} v */
const safe = (v) => { const s = String(v ?? ""); return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; };
/** @param {number} n */
const column = (n) => { let s = ""; for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

/** Rows as an Excel workbook (.xlsx): one sheet, the first row its header.  @param {unknown[][]} rows @param {string} name @returns {Uint8Array} */
export function xlsx(rows, name = "Evidence") {
  const sheetRows = rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => {
    const ref = `${column(c)}${r + 1}`;
    if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
    const t = safe(v);
    return t === "" ? "" : `<c r="${ref}" t="inlineStr"${r === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${x(t.slice(0, 32_000))}</t></is></c>`;
  }).join("")}</row>`).join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${sheetRows}</sheetData></worksheet>`;
  return zip([
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${x(name.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>` },
    { name: "xl/worksheets/sheet1.xml", data: sheet },
  ]);
}

/** A file's name: the review's title, made safe.  @param {string} title @param {string} ext */
export const fileName = (title, ext) => `${String(title || "review").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "review"}.${ext}`; // eslint-disable-line no-control-regex

export { LANG_NAMES };
