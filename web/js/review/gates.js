// @ts-check
// 小道 · 科研综述 — the review's gates, R0–R10 (the proposal's §11), each read from what the review holds, never from what
// a model says of it.  A gate passes, warns (the manuscript may stand, with the problem listed for its human authors) or
// fails (the sentences it names are revised, at most twice, and what is still wrong is marked in the manuscript and
// listed).  The rules no prompt can lift:
//   * a citation names a record a retrieval returned (R2, R7): an id the model made up is no source;
//   * a number a cited sentence states is in what it cites (R6); a sentence states a number without a citation only in
//     the methods, whose numbers are the search log's;
//   * a claim rests on the words of its sources (R5): by an independent reading (the critic's verdicts), and where that
//     gave none, by its words in what it cites when the two share a language (English, or Chinese in either script) — a
//     sentence neither can read is listed as unverified, never passed as read;
//   * an ancient text is historical evidence: a claim resting on classical sources alone states no clinical efficacy
//     (R9) — Preference(u, c) ⇏ Validity(c), and neither does antiquity;
//   * every disagreement between sources the integration found is discussed (R8);
//   * the text, the evidence tables and the references hold the same records, one to one (R_table_sync): a record
//     included is cited, and one cited nowhere is not included;
//   * the flow's numbers add up (R_prisma_math): identified − duplicates − ranked = screened, screened − excluded = included;
//   * a historical section follows its sources in the order of their dates (R_chrono_order);
//   * a classical passage holding a modern term is not cited as ancient, and a toxic herb the text names carries its
//     safety note (R_anachronism_safety).
// A gate that fails on a sentence flags it (revised, at most twice; what still fails is withheld from the text and
// listed); one that fails on a section asks for a repair of it (`repairs`: R8's undiscussed disagreements, the records
// cited nowhere, a historical section out of order), in the same bounded rounds.

import { dedupe, EV_ID, normal, numbersIn, possibleDuplicates, quoteMatch, termsOf, textOf } from "./evidence.js";
import { citedIn } from "./styles.js";
import { blocks, CHRONOLOGICAL, citesEvidence, DISCLAIMING } from "./outline.js";
import { proseFindings } from "./prose.js";
import { names } from "./figures.js";
import { anachronisms, safetyNote, toSimplified, toxicIn } from "./classics.js";

/** @typedef {import("./evidence.js").Evidence} Evidence */
/** @typedef {{ gate: string, section: string, index: number, sentence: string, why: string }} Flag */
/** @typedef {{ status: "pass" | "warn" | "fail", checked: number, problems: string[] }} GateResult */
/** @typedef {{ gate: string, section: string, task: string, ids: string[] }} Repair  a section's repair: what to do, and the records it bears on */

/** The gates in the order they are read: R10, whether the review is ready for its human authors, sums up the rest. */
export { CHRONOLOGICAL, DISCLAIMING };
export const GATES = Object.freeze(["R0", "R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "R9", "R_table_sync", "R_prisma_math", "R_chrono_order",
  "R_anachronism_safety", "R10"]);
/** A sentence saying that the classical texts are no proof of efficacy, in each language (the review says it where
 * DISCLAIMING allows, and nowhere else). */
const DISCLAIMER = {
  en: /\b(?:historical (?:and|or) (?:theoretical|textual)|textual (?:and|or) historical)\b[^.]*\b(?:evidence|value|interest|significance)\b[^.]*\b(?:not|no|never|rather than|cannot)\b|\b(?:not|no|never|cannot)\b[^.]*\b(?:proof|evidence|establish\w*|demonstrat\w*)\b[^.]*\b(?:clinical|modern) (?:efficacy|effectiveness)\b/i,
  zh: /(?:历史|理论|文献)(?:和|与|及|或)?(?:理论|文献|历史)?(?:价值|意义|证据|依据)[^。]*(?:不能|不可|并非|不等于|不足以|而非)|(?:不能|不可|并非|不等于|不足以)[^。]*(?:现代)?临床(?:疗效|有效性)(?:的)?(?:证据|依据|证明)/,
  "zh-Hant": /(?:歷史|理論|文獻)(?:和|與|及|或)?(?:理論|文獻|歷史)?(?:價值|意義|證據|依據)[^。]*(?:不能|不可|並非|不等於|不足以|而非)|(?:不能|不可|並非|不等於|不足以)[^。]*(?:現代)?臨床(?:療效|有效性)(?:的)?(?:證據|依據|證明)/,
  ja: /(?:歴史的|理論的|文献的)[^。]*(?:臨床的)?(?:有効性|効果)[^。]*(?:ない|ません)/, ko: /(?:역사적|이론적|문헌적)[^.]*(?:임상적)?(?:효능|효과|유효성)[^.]*(?:않|없|아니)/,
  fr: /\b(?:historique|théorique|textuel)\w*\b[^.]*\b(?:ne|pas|non|sans)\b[^.]*\b(?:efficacité|preuve)\b/i, de: /\b(?:historisch|theoretisch|textlich)\w*\b[^.]*\b(?:nicht|kein\w*)\b[^.]*\b(?:Wirksamkeit|Beweis|Nachweis)\b/i,
  es: /\b(?:histórico|teórico|textual)\w*\b[^.]*\b(?:no|sin)\b[^.]*\b(?:eficacia|prueba)\b/i, ru: /(?:историческ|теоретическ|текстов)\w*[^.]*(?:не|нет)[^.]*(?:эффективност|доказательств)/i,
};
/** Whether a sentence disclaims the classical texts as proof of efficacy.  @param {string} s @param {string} lang */
export const disclaims = (s, lang) => (DISCLAIMER[/** @type {keyof typeof DISCLAIMER} */ (lang)] || DISCLAIMER.en).test(s.replace(/\[[^\]]*\]/g, ""));
/** The share of a historical section's sources discussed out of the order of their dates past which it is reordered. */
export const CHRONO_TOLERANCE = 0.3;
export const SUPPORT = 0.3;  // the share of a cited sentence's terms its sources must hold (R5, a shared language)
/** The share of a text's letters in Chinese, Japanese or Korean characters, each counted as a word's worth (four).
 * @param {string} t */
function wideShare(t) {
  const wide = (t.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu) || []).length;
  const letters = (t.match(/\p{L}/gu) || []).length;
  return letters ? (4 * wide) / (letters + 3 * wide) : 0;
}
/** The language R5's reading of words compares a sentence in with what it cites, where the manuscript's is one it can:
 * English word by word, Chinese (simplified or traditional, read simplified) by its character pairs.  A source compares
 * only in the same language and script — never a classical passage, literary Chinese that a modern sentence restates
 * rather than repeats, nor a Chinese study with an English abstract.  @param {string} lang @param {Evidence[]} records
 * @returns {((t: string) => Set<string>) | null}  the terms of a text, or null: not to be compared */
function readerFor(lang, records) {
  const chinese = lang === "zh" || lang === "zh-Hant";
  if (lang !== "en" && !chinese) return null;
  const same = records.every((r) => {
    if (r.source_type === "classical_text") return false;
    const wide = wideShare(textOf(r)) >= 0.5;
    return chinese ? wide && (!r.language || /^(?:zh|chi|zho|cmn)(?:-|$)/i.test(r.language)) : !wide && (!r.language || /^(?:en|eng)$/i.test(r.language));
  });
  if (!same) return null;
  return chinese ? (x) => termsOf(toSimplified(x)) : (x) => termsOf(x);
}
const MOST_PROBLEMS = 40;

/** A text's sentences, paragraph by paragraph, its subheadings aside; their citations kept with them (et al., e.g.,
 * decimals and the like are no ends).  @param {string} text */
export function sentences(text) {
  return blocks(text).filter((b) => b.kind === "paragraph").flatMap((b) => sentencesOf(b.text));
}

// a quotation's own stops, which end no sentence of the text quoting it: each held by a mark of its own while it is split
const HELD = /** @type {Record<string, string>} */ ({ ".": "\u0000", "。": "\u0001", "！": "\u0002", "？": "\u0003", "!": "\u0004", "?": "\u0005" });
const RELEASED = Object.fromEntries(Object.entries(HELD).map(([k, v]) => [v, k]));
const QUOTED = /“[^“”\n]*”|「[^「」\n]*」|『[^『』\n]*』|"[^"\n]*"/g;

/** One paragraph's sentences: a quotation's stops end none ("《难经》云：“肺之积，名曰息贲。久不已……”" is one), the
 * stop just before its closing mark does, with the citation after it.  @param {string} text */
export function sentencesOf(text) {
  const protectedText = String(text || "")
    .replace(/\b(et al|e\.g|i\.e|cf|vs|Fig|Figs|No|Vol|approx|ca)\./gi, (m) => m.replace(/\./g, "\u0000"))
    .replace(/(\d)\.(\d)/g, "$1\u0000$2")
    .replace(QUOTED, (q) => q.replace(/[.。！？!?](?![.。！？!?]*[”」』"]$)/g, (c) => HELD[c]));
  const out = [];
  for (const m of protectedText.matchAll(/[^.!?。！？]+(?:[.!?。！？]+[”’」』"]*(?:\s*\[(?:ev_\d{6}(?:\s*[;,]\s*)?)+\]。?)?|$)/g)) {
    const s = m[0].replace(/[\u0000-\u0005]/g, (c) => RELEASED[c]).trim();
    if (s) out.push(s);
  }
  return out;
}

/** Words as a whole, in a language whose words may end in an accented letter (where \b does not hold): "efficacité".
 * @param {string} alts */
const WHOLE = (alts) => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alts})(?![\\p{L}\\p{N}_])`, "iu");
const EFFICACY = {
  en: /\b(effective|efficacy|efficacious|cures?|cured|curative|clinically (?:proven|effective|beneficial)|proven to|therapeutic effects?|treats?)\b/i,
  zh: /(疗效|有效|治愈|治疗效果|临床证实|临床有效|显著改善)/,
  "zh-Hant": /(療效|有效|治癒|治療效果|臨床證實|臨床有效|顯著改善)/,
  ja: /(有効|効果がある|治癒|臨床的に証明)/,
  ko: /(효과적|효능|치유|임상적으로 입증)/,
  fr: WHOLE("efficace|efficacité|guérit|guérison|cliniquement prouvé"),
  de: WHOLE("wirksam|Wirksamkeit|heilt|Heilung|klinisch erwiesen"),
  es: WHOLE("eficaz|eficacia|cura|curación|clínicamente probado"),
  ru: /(эффективн|излечива|клинически доказан)/i,
};
/** Words that deny or limit a claim, in each language (Japanese and Korean deny after the verb: the clause is read whole). */
const NEGATION = {
  en: /\b(?:not|no|never|cannot|can't|nor|neither|without|insufficient|unproven|unestablished|lacks?|lacking|fails?|unable|unclear|uncertain)\b/i,
  zh: /(不|未|非|无|没有|并非|难以|缺乏|尚无|有待)/, "zh-Hant": /(不|未|非|無|沒有|並非|難以|缺乏|尚無|有待)/,
  ja: /(ない|ません|ず[、。]|ずに|なく|不十分|未確立)/, ko: /(않|없|못|아니|불충분|불확실)/,
  fr: /(?<![\p{L}\p{N}_])(?:n['’]|(?:ne|pas|aucun\p{L}*|jamais|sans|insuffisant\p{L}*)(?![\p{L}\p{N}_]))/iu,
  de: WHOLE("nicht|kein\\p{L}*|nie|ohne|unzureichend\\p{L}*|unklar"), es: WHOLE("no|nunca|sin|ningún|ninguna|insuficiente\\p{L}*"), ru: /(?<![\p{L}\p{N}_])(?:не|нет|без|ни|недостаточн\p{L}*)(?![\p{L}\p{N}_])/iu,
};
const CLAUSE_END = /[,;:，；：、。.!?！？—–]/;
/** Whether the clause a sentence's efficacy word stands in denies or limits it ("does not prove its efficacy", "疗效尚未证实").
 * @param {string} s @param {string} lang */
export function negated(s, lang) {
  const t = s.replace(/\[[^\]]*\]/g, "");
  const m = (EFFICACY[/** @type {keyof typeof EFFICACY} */ (lang)] || EFFICACY.en).exec(t);
  if (!m) return false;
  let a = m.index, b = m.index + m[0].length;
  while (a > 0 && !CLAUSE_END.test(t[a - 1])) a--;
  while (b < t.length && !CLAUSE_END.test(t[b])) b++;
  return (NEGATION[/** @type {keyof typeof NEGATION} */ (lang)] || NEGATION.en).test(t.slice(a, b));
}
/** A sentence's words that claim a clinical effect, in the manuscript's language — a denial of one is none.
 * @param {string} s @param {string} lang */
export const claimsEfficacy = (s, lang) => (EFFICACY[/** @type {keyof typeof EFFICACY} */ (lang)] || EFFICACY.en).test(s.replace(/\[[^\]]*\]/g, "")) && !negated(s, lang);

/** A sentence about the review's own evidence base instead of the literature: an apology in place of content. */
export const PLACEHOLDER = /(?:(?:in|from) the (?:current|present|available|provided) evidence(?: base| records| set)?|(?:the )?(?:evidence )?records? (?:provided|given|supplied)|no (?:relevant )?(?:records?|evidence) (?:is |are |was |were )?(?:available|provided) (?:in|from) the|现有证据库|证据库中|所(?:提供|给出|给)的(?:证据|记录|文献)|证据记录(?:中|里)|現有證據庫|證據庫中|所提供的(?:證據|記錄|文獻))/i;

const CONTRAST = {
  // a connective opening the sentence, or words that say a contrast wherever they are — not a finding's own "differ"
  en: /^\W*(however|in contrast|by contrast|conversely|unlike|on the other hand|yet|but|whereas|although)\b|\b(in contrast|by contrast|however|conversely|disagree\w*|contradict\w*|inconsistent with)\b/i,
  zh: /^\W*(然而|但|相反|与此不同|不同的是|与之相反)|(与之相反|相互矛盾|结论不一致|结果不一致)/, "zh-Hant": /^\W*(然而|但|相反|與此不同|不同的是|與之相反)|(與之相反|相互矛盾|結論不一致|結果不一致)/,
  ja: /^\W*(しかし|一方|対照的に)|(矛盾|一致しない)/, ko: /^\W*(그러나|반면|대조적으로)|(상반|일치하지 않)/,
  fr: /^\W*(cependant|en revanche|mais|contrairement)\b|\b(en revanche|contredi\w*)\b/i, de: /^\W*(jedoch|dagegen|aber|im Gegensatz)\b|\b(im Gegensatz|widerspr\w*)\b/i,
  es: /^\W*(sin embargo|en cambio|pero|a diferencia)\b|\b(en cambio|contradi\w*)\b/i, ru: /^\W*(однако|напротив|но|в отличие)|(противореч)/i,
};

const STRONG = /\b(showed|shown|demonstrat\w*|significant\w*|increase[sd]?|decrease[sd]?|reduce[sd]?|improve[sd]?|associated with|found that|reported)\b|%|显著|表明|证明|发现|顯著|證明/i;

/**
 * @typedef {object} ReviewView  what the gates read of a review (pipeline.js keeps it)
 * @property {{ topic: string, type: string, language: string, words: number, scope: string }} config
 * @property {any} question
 * @property {any} protocol
 * @property {{ source: string, query: string, status: string, count: number }[]} searches
 * @property {Map<string, Evidence>} evidence
 * @property {Map<string, { decision: string, reason: string }>} screening
 * @property {{ a: string, b: string, about: string }[]} conflicts
 * @property {{ key: string, role: string, heading: string, text: string, evidence?: string[] }[]} sections  `evidence`: the records the section was given
 * @property {string} abstract
 * @property {Map<string, { i: number, verdict: string, reason: string, asserts_efficacy?: boolean }[]>} critic  the independent reading's verdicts, by section
 * @property {{ facts: Record<string, number> }} methods  the search log's numbers, which the methods section states
 * @property {number} budgetWords
 * @property {{ kind: "figure" | "table", n: number }[]} [figures]  the figures and tables the text must name
 * @property {{ identified: number, duplicates: number, ranked?: number, screened: number, excluded: number, included: number }} [flow]  the flow diagram's numbers
 * @property {Set<string>} [anachronistic]  the classical records holding a modern term, set apart for a human to read
 */

/** @param {string[]} problems @param {boolean} failed @param {number} checked @returns {GateResult} */
const result = (problems, failed, checked) => ({ status: failed ? "fail" : problems.length ? "warn" : "pass", checked, problems: problems.slice(0, MOST_PROBLEMS) });

/** Count a text's words as a manuscript is measured: words, and a character of Chinese, Japanese or Korean as two
 * thirds of one.  @param {string} text */
export function wordCount(text) {
  const t = String(text || "").replace(/\[(?:ev_\d{6}(?:\s*[;,]\s*)?)+\]/g, " ");
  const wide = (t.match(/[぀-ヿ㐀-鿿豈-﫿가-힯]/g) || []).length;
  const words = (t.replace(/[぀-ヿ㐀-鿿豈-﫿가-힯]/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  return words + Math.round((wide * 2) / 3);
}

/**
 * Every gate, the sentences to revise and the sections to repair.  @param {ReviewView} v
 * @returns {{ gates: Record<string, GateResult>, flags: Flag[], repairs: Repair[] }}
 */
export function verify(v) {
  /** @type {Record<string, GateResult>} */
  const gates = {};
  /** @type {Flag[]} */
  const flags = [];
  /** @type {Repair[]} */
  const repairs = [];
  const lang = v.config.language;
  const included = [...v.evidence.values()].filter((r) => v.screening.get(/** @type {string} */ (r.evidence_id))?.decision === "include");
  /** @type {Set<string | null>} */
  const includedIds = new Set(included.map((r) => r.evidence_id));

  // R0 — the question and its scope
  {
    const p = [];
    if (!String(v.question?.objective || "").trim()) p.push("no objective");
    if (!Array.isArray(v.question?.concepts) || v.question.concepts.length < 1) p.push("no key concepts");
    gates.R0 = result(p, p.length > 0, 1);
  }
  // R1 — the searches: each database the protocol named searched, criteria written, each concept searched for
  {
    const p = [];
    const named = Array.isArray(v.protocol?.databases) ? v.protocol.databases : [];
    for (const db of named) if (!v.searches.some((s) => s.source === db && s.status === "ok")) p.push(`${db}: not searched`);
    if (!(v.protocol?.inclusion || []).length) p.push("no inclusion criteria");
    if (!(v.protocol?.exclusion || []).length) p.push("no exclusion criteria");
    const queries = normal(v.searches.map((s) => s.query).join(" | "));
    for (const c of v.question?.concepts || []) {
      const forms = [c.term, ...(c.synonyms || []), c.chinese, ...(c.classical || [])].filter(Boolean).map(normal).filter(Boolean);
      if (forms.length && !forms.some((f) => queries.includes(f))) p.push(`concept not searched: ${c.term}`);
    }
    gates.R1 = result(p, !v.searches.some((s) => s.status === "ok") || !(v.protocol?.inclusion || []).length, named.length);
  }
  // the manuscript's sentences, with what they cite
  const parts = v.sections.map((s) => ({ s, list: sentences(s.text) }));
  const cited = new Set(parts.flatMap(({ list }) => list.flatMap(citedIn)));
  // R2 — every citation a retrieved, included record; their metadata the registries'
  {
    const p = [];
    let failed = false;
    for (const { s, list } of parts) list.forEach((sentence, index) => {
      for (const id of citedIn(sentence)) {
        if (!EV_ID.test(id) || !v.evidence.has(id)) {
          failed = true;
          flags.push({ gate: "R2", section: s.key, index, sentence, why: `cites ${id}, which no search returned` });
        } else if (!includedIds.has(id)) {
          flags.push({ gate: "R2", section: s.key, index, sentence, why: `cites ${id}, which the screening excluded` });
        }
      }
    });
    for (const r of included) {
      if (!r.provenance.length) { failed = true; p.push(`${r.evidence_id}: no retrieval it came from`); }
      if (cited.has(/** @type {string} */ (r.evidence_id)) && !r.metadata_verified) p.push(`${r.evidence_id}: metadata not confirmed by its registry`);
    }
    gates.R2 = result([...p, ...flags.filter((f) => f.gate === "R2").map((f) => f.why)], failed, cited.size);
  }
  // R3 — eligibility and duplicates
  {
    const p = [];
    let failed = false;
    const twice = dedupe(included.map((r) => ({ ...r }))).duplicates;
    for (const d of twice) { failed = true; p.push(`included twice: ${d.kept} and ${d.dropped}`); }
    // records kept apart that may be one work (the same title a year apart, or under two DOIs): for a person to decide
    for (const x of possibleDuplicates(included)) p.push(`possibly one work twice: ${x.a.evidence_id} and ${x.b.evidence_id} — ${x.why}`);
    for (const [id, s] of v.screening) if (s.decision === "exclude" && !String(s.reason || "").trim()) p.push(`${id}: excluded without a reason`);
    for (const r of included) if (r.retraction_status === "retracted" || r.source_type === "retraction_notice") { failed = true; p.push(`${r.evidence_id}: retracted, and included`); }
    gates.R3 = result(p, failed, v.screening.size);
  }
  // R4 — what was extracted stands on its source's words
  {
    const p = [];
    /** @type {string[]} */
    const near = [];
    let n = 0;
    for (const r of included) {
      const source = [r.abstract, ...(r.full_text_access ? [/** @type {any} */ (r).full_text || ""] : [])].join("\n");
      for (const f of r.key_findings) {
        n++;
        const match = quoteMatch(f.quote, source);
        if (!match) p.push(`${r.evidence_id}: a finding's quote is not in its source`);
        else if (match === "approximate") near.push(`${r.evidence_id}: a finding's quote is in its source only with its spacing set aside — to be confirmed by a person`);
      }
      if (r.sample_size !== null && !numbersIn(source).includes(String(r.sample_size))) p.push(`${r.evidence_id}: sample size ${r.sample_size} is not in its source`);
    }
    gates.R4 = result([...p, ...near], p.length > 0, n);
  }
  // R5 and R6 — each sentence against what it cites
  {
    /** @type {string[]} */
    const p5 = [];
    /** @type {string[]} */
    const p6 = [];
    /** @type {Map<string, number>} */
    const unread = new Map();  // by section: the cited sentences neither the independent reading nor their words could check
    let n5 = 0;
    for (const { s, list } of parts) {
      const verdicts = v.critic.get(s.key) || [];
      const evidenceBased = citesEvidence(s.role);
      list.forEach((sentence, index) => {
        const ids = citedIn(sentence).filter((id) => v.evidence.has(id));
        const bare = sentence.replace(/\[[^\]]*\]/g, " ");
        const nums = numbersIn(bare);
        if (s.role === "methods") {
          const facts = new Set(Object.values(v.methods.facts).map(String));
          for (const x of nums) if (!facts.has(x) && !/^(19|20)\d\d$/.test(x)) {
            p6.push(`methods states ${x}, which the search log does not`);
            flags.push({ gate: "R6", section: s.key, index, sentence, why: `${x} is not in the search log` });
          }
          return;
        }
        if (!ids.length) {
          if (evidenceBased && (nums.length || STRONG.test(bare))) {
            p5.push(`uncited claim in ${s.heading}`);
            flags.push({ gate: "R5", section: s.key, index, sentence, why: "states a finding without a citation" });
          }
          return;
        }
        n5++;
        const records = ids.map((id) => /** @type {Evidence} */ (v.evidence.get(id)));
        const their = records.map(textOf).join("\n");
        const verdict = verdicts.find((x) => x.i === index);
        const terms = verdict ? null : readerFor(lang, records);
        if (verdict?.verdict === "unsupported") {
          p5.push(`${s.heading}: ${verdict.reason || "not supported by what it cites"}`);
          flags.push({ gate: "R5", section: s.key, index, sentence, why: verdict.reason || "not supported by what it cites" });
        } else if (terms) {
          const mine = terms(bare);
          const theirs = terms(their);
          const held = [...mine].filter((t) => theirs.has(t)).length;
          if (mine.size >= 3 && held / mine.size < SUPPORT) {
            p5.push(`${s.heading}: few of a sentence's words are in what it cites`);
            flags.push({ gate: "R5", section: s.key, index, sentence, why: "its words are not in what it cites" });
          }
        } else if (!verdict) unread.set(s.heading, (unread.get(s.heading) || 0) + 1);
        const theirNumbers = new Set([...numbersIn(their), ...records.map((r) => String(r.publication_year ?? ""))]);
        for (const x of nums) if (!theirNumbers.has(x)) {
          p6.push(`${s.heading}: ${x} is not in what it cites`);
          flags.push({ gate: "R6", section: s.key, index, sentence, why: `${x} is not in what it cites` });
        }
      });
    }
    // what nothing read is no support found wanting, nor support found: listed for the authors, unverified
    const unverified = [...unread].map(([heading, k]) => `${heading}: ${k} cited sentence(s) not checked against what they cite — no independent reading, `
      + "and no language they share with it to compare their words in: their support is unverified");
    gates.R5 = result([...p5, ...unverified], p5.length > 0, n5);
    gates.R6 = result(p6, p6.length > 0, n5);
  }
  // R7 — the references: every one cited, every citation a reference with what it needs
  {
    const p = [];
    for (const id of cited) {
      const r = v.evidence.get(id);
      if (!r) continue; // R2's
      if (!r.title) p.push(`${id}: no title`);
      if (r.source_type !== "classical_text" && !r.publication_year) p.push(`${id}: no year`);
      if (r.source_type !== "classical_text" && !r.journal && !r.identifiers.doi) p.push(`${id}: neither journal nor DOI`);
    }
    gates.R7 = result(p, [...cited].some((id) => !v.evidence.has(id)), cited.size);
  }
  // R8 — the disagreements, each discussed: one sentence citing both sides, or two neighbours, one each, the second
  // saying that it differs (however, in contrast, 然而 …) — two findings set side by side are no discussion
  {
    const p = [];
    const contrast = CONTRAST[/** @type {keyof typeof CONTRAST} */ (lang)] || CONTRAST.en;
    for (const c of v.conflicts) {
      const discussed = parts.some(({ list }) => list.some((sentence, i) => {
        const here = new Set(citedIn(sentence));
        if (here.has(c.a) && here.has(c.b)) return true;
        const next = list[i + 1] || "";
        const there = new Set(citedIn(next));
        return ((here.has(c.a) && there.has(c.b)) || (here.has(c.b) && there.has(c.a))) && contrast.test(next);
      }));
      if (discussed) continue;
      p.push(`not discussed: ${c.a} and ${c.b} disagree on ${c.about}`);
      // repaired in the section given both sides, else the one citing either, else where the evidence is weighed
      const target = v.sections.find((s) => s.evidence?.includes(c.a) && s.evidence?.includes(c.b))
        || parts.find(({ list }) => list.some((x) => citedIn(x).some((id) => id === c.a || id === c.b)))?.s
        || v.sections.find((s) => ["appraisal", "synthesis", "challenges", "integration"].includes(s.role))
        || v.sections.find((s) => citesEvidence(s.role) && s.role !== "introduction");
      if (target) repairs.push({ gate: "R8", section: target.key, ids: [c.a, c.b],
        task: `discuss the disagreement between [${c.a}] and [${c.b}] about ${JSON.stringify(c.about)}: one sentence citing both, or two neighbouring sentences, the second saying how it differs` });
    }
    gates.R8 = result(p, p.length > 0, v.conflicts.length);
  }
  // R9 — the manuscript whole: its sections, its length, its abstract, and antiquity no proof of efficacy
  {
    const p = [];
    let failed = false;
    for (const s of v.sections) if (!String(s.text || "").trim()) { failed = true; p.push(`empty: ${s.heading}`); }
    const words = v.sections.reduce((a, s) => a + wordCount(s.text), 0) + wordCount(v.abstract);
    if (words > v.budgetWords) { failed = true; p.push(`${words} words, past the bound of ${v.budgetWords}`); }
    if (words < v.config.words * 0.7) p.push(`${words} words, short of the ${v.config.words} asked for`);
    const aw = wordCount(v.abstract);
    if (aw < 80 || aw > 400) p.push(`an abstract of ${aw} words`);
    for (const { s, list } of parts) list.forEach((sentence, index) => {
      const ids = citedIn(sentence).filter((id) => v.evidence.has(id));
      const classicalOnly = ids.length > 0 && ids.every((id) => v.evidence.get(id)?.source_type === "classical_text");
      if (!DISCLAIMING.includes(s.role) && disclaims(sentence, lang)) {
        p.push(`${s.heading}: the classical texts' evidential status said again (the introduction and the conclusions state it)`);
        flags.push({ gate: "R9", section: s.key, index, sentence, why: "a disclaimer said again: the review states the classical texts' status once, in its introduction and conclusions — cut it" });
      }
      if (PLACEHOLDER.test(sentence)) {
        failed = true;
        p.push(`${s.heading}: a sentence about the review's own evidence base, not the literature`);
        flags.push({ gate: "R9", section: s.key, index, sentence, why: "a placeholder about the review's own evidence: say what the literature shows and where it stops, or cut it" });
      }
      // the independent reading judges what the words alone cannot (a denial of efficacy is none); without it, the words
      const judged = (v.critic.get(s.key) || []).find((x) => x.i === index && typeof (/** @type {any} */ (x)).asserts_efficacy === "boolean");
      const asserts = (/** @type {RegExp} */ (EFFICACY[/** @type {keyof typeof EFFICACY} */ (lang)] || EFFICACY.en)).test(sentence.replace(/\[[^\]]*\]/g, ""))
        && (judged ? /** @type {any} */ (judged).asserts_efficacy === true : !negated(sentence, lang));
      if (classicalOnly && asserts) {
        failed = true;
        p.push(`${s.heading}: a classical text cited as proof of clinical efficacy`);
        flags.push({ gate: "R9", section: s.key, index, sentence, why: "an ancient text's association presented as clinical efficacy" });
      }
    });
    // the prose as an editor reads it (prose.js), and the figures and tables the text must name: warnings for its authors
    const prose = proseFindings(v.sections.map((s) => ({ key: s.key, heading: s.heading, role: s.role, list: sentences(s.text),
      paragraphs: blocks(s.text).filter((b) => b.kind === "paragraph").map((b) => sentencesOf(b.text)) })), lang);
    const heading = (/** @type {string} */ key) => v.sections.find((s) => s.key === key)?.heading || key;
    for (const f of prose.slice(0, 12)) p.push(`${heading(f.section)}: ${f.why}`);
    if (prose.length > 12) p.push(`… and ${prose.length - 12} more of the prose's problems`);
    const all = v.sections.map((s) => s.text).join("\n");
    for (const f of v.figures || []) if (!names(all, f.kind, f.n, lang)) p.push(`${f.kind === "figure" ? "figure" : "table"} ${f.n} is named nowhere in the text`);
    gates.R9 = result(p, failed, v.sections.length);
  }
  // R_table_sync — the text, the evidence tables and the references hold the same records: every record included (a
  // row of a table, and so a reference) is cited, and every record cited is included (R2 flags those that are not)
  {
    const p = [];
    const uncited = included.filter((r) => !cited.has(/** @type {string} */ (r.evidence_id)));
    for (const r of uncited) p.push(`${r.evidence_id}: in the evidence tables, cited nowhere in the text`);
    for (const id of cited) if (v.evidence.has(id) && !includedIds.has(id)) p.push(`${id}: cited, but not among the included records`);
    // each record cited nowhere is asked of the section given it (else of the first that holds its kind of evidence)
    /** @type {Map<string, string[]>} */
    const by = new Map();
    for (const r of uncited) {
      const id = /** @type {string} */ (r.evidence_id);
      const classical = r.source_type === "classical_text";
      const home = v.sections.find((s) => s.evidence?.includes(id))
        || v.sections.find((s) => (classical ? CHRONOLOGICAL.includes(s.role) : ["modern", "theme", "positions", "mechanisms", "emerging", "integration"].includes(s.role)))
        || v.sections.find((s) => citesEvidence(s.role) && s.role !== "introduction" && s.role !== "conclusions");
      if (home) by.set(home.key, [...(by.get(home.key) || []), id]);
    }
    for (const [section, ids] of by) repairs.push({ gate: "R_table_sync", section, ids: ids.slice(0, 6),
      task: `cite each of these records where it bears on what the section says, adding at most a sentence for each (or none: a record that adds nothing will be left out of the review): ${ids.slice(0, 6).map((id) => `[${id}]`).join(" ")}` });
    gates.R_table_sync = result(p, uncited.length > 0, included.length);
  }
  // R_prisma_math — the flow's arithmetic: identified − duplicates − ranked (the classical passages below their
  // selection) = screened, screened − excluded = included, and each record screened has its decision
  {
    const p = [];
    const f = v.flow;
    if (f) {
      const ranked = f.ranked || 0;
      if (f.identified - f.duplicates - ranked !== f.screened) p.push(`identified ${f.identified} − duplicates ${f.duplicates}${ranked ? ` − ranked out ${ranked}` : ""} ≠ screened ${f.screened}`);
      if (f.screened - f.excluded !== f.included) p.push(`screened ${f.screened} − excluded ${f.excluded} ≠ included ${f.included}`);
      if (f.duplicates < 0 || f.identified - ranked < f.screened) p.push(`more records screened (${f.screened}) than identified (${f.identified})`);
      if (f.included !== included.length) p.push(`the flow includes ${f.included}, the evidence tables ${included.length}`);
    }
    const undecided = [...v.evidence.keys()].filter((id) => !v.screening.has(id)).length;
    if (undecided) p.push(`${undecided} record(s) screened without a decision`);
    gates.R_prisma_math = result(p, p.length > 0, f ? 4 : 0);
  }
  // R_chrono_order — a historical section discusses its classical sources in the order of their dates: past the
  // tolerance, adjacent pairs out of order, the section is asked to follow them in order
  {
    const p = [];
    let n = 0;
    for (const { s, list } of parts) {
      if (!CHRONOLOGICAL.includes(s.role)) continue;
      /** @type {string[]} */
      const seen = [];
      for (const id of list.flatMap(citedIn)) {
        const r = v.evidence.get(id);
        if (r?.source_type === "classical_text" && Number.isInteger(r.publication_year) && !seen.includes(id)) seen.push(id);
      }
      if (seen.length < 4) continue;
      n++;
      const years = seen.map((id) => /** @type {number} */ (v.evidence.get(id)?.publication_year));
      let inversions = 0;
      for (let i = 0; i + 1 < years.length; i++) if (years[i] > years[i + 1]) inversions++;
      if (inversions / (years.length - 1) <= CHRONO_TOLERANCE) continue;
      p.push(`${s.heading}: ${inversions} of ${years.length - 1} neighbouring sources out of the order of their dates`);
      const ordered = [...seen].sort((a, b) => /** @type {number} */ (v.evidence.get(a)?.publication_year) - /** @type {number} */ (v.evidence.get(b)?.publication_year));
      repairs.push({ gate: "R_chrono_order", section: s.key, ids: ordered,
        task: `follow the classical sources in the order of their dates, earliest first, each era's in turn: ${ordered.map((id) => `[${id}] (${yearLabel(/** @type {number} */ (v.evidence.get(id)?.publication_year))})`).join(", ")}` });
    }
    gates.R_chrono_order = result(p, false, n);
  }
  // R_anachronism_safety — a classical passage holding a modern term (水针, 抗生素 …) is no ancient source: a sentence
  // citing it is withheld, and the record is for a human to read; each toxic herb the text names carries its note
  {
    const p = [];
    let failed = false;
    const modern = (/** @type {string} */ id) => {
      const r = v.evidence.get(id);
      if (!r || r.source_type !== "classical_text") return [];
      if (v.anachronistic?.has(id)) return ["a modern term"];
      // its text read with its date (a passage dated after a term came into use may hold it); the corpus's flags of a
      // later edition's layer (a name written before its time) are the screening's to weigh, not a modern term
      return anachronisms(String(/** @type {any} */ (r).full_text || r.abstract || ""), { year: r.publication_year ?? null });
    };
    for (const { s, list } of parts) list.forEach((sentence, index) => {
      for (const id of citedIn(sentence)) {
        const terms = modern(id);
        if (!terms.length) continue;
        failed = true;
        p.push(`${id}: a classical passage holding ${terms.slice(0, 3).join(", ")} — cited as ancient`);
        flags.push({ gate: "R_anachronism_safety", section: s.key, index, sentence, why: `cites ${id}, a passage holding ${terms.slice(0, 3).join(", ")}: not an ancient source as it stands` });
      }
    });
    const all = v.sections.map((s) => s.text).join("\n");
    const herbs = toxicIn(all);
    for (const h of herbs) if (!safetyNote(h, lang)) { failed = true; p.push(`${h}: named, with no safety note`); }
    gates.R_anachronism_safety = result(p, failed, herbs.length + included.filter((r) => r.source_type === "classical_text").length);
  }
  // R10 — ready for its human authors: what the gates left is listed with it
  {
    const open = GATES.filter((g) => g !== "R10" && gates[g]?.status === "fail");
    gates.R10 = result(open.map((g) => `${g} has problems to resolve`), false, GATES.length - 1);
  }
  return { gates, flags, repairs };
}

/** A year as a reader dates it: 1065, or 200 BCE.  @param {number} y */
const yearLabel = (y) => (y < 0 ? `${-y} BCE` : String(y));

/** Each section's flagged sentences, by index.  @param {Flag[]} flags */
export function flagsBySection(flags) {
  /** @type {Map<string, Map<number, string[]>>} */
  const out = new Map();
  for (const f of flags) {
    if (!out.has(f.section)) out.set(f.section, new Map());
    const s = /** @type {Map<number, string[]>} */ (out.get(f.section));
    s.set(f.index, [...(s.get(f.index) || []), `${f.gate}: ${f.why}`]);
  }
  return out;
}
