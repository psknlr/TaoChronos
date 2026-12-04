// @ts-check
// 小道 · 科研综述 — what stands between a draft and its release, by rule and never by a model.
//
//   * The citation anchors a model writes are made one form before any check reads them: [[ev_000017]], 【ev_000017】,
//     (ev_000017), ev_17 and their like become [ev_000017]; neighbours [ev_1][ev_2] one bracket.  Resolved to numbers
//     only at the manuscript (styles.js), so that what the gates read and what the reader sees are the same records.
//   * The release gate: a manuscript holding what is not the review's own — an evidence id, a verification mark, an
//     internal field or identifier, an instruction or a check's record that a model let through — is not released.  No
//     setting lifts it: the exports of the manuscript's text (Markdown, Word, the printed PDF) are refused while it
//     holds one, and the finished review withholds the sentence that does (pipeline.js, assembly).

/** @typedef {{ kind: string, where: string, excerpt: string }} Leak  what leaked, where (a section's key, "title", "abstract" …), and around it */

/** One citation anchor, as the review writes it. */
export const ANCHOR = /\[(?:ev_\d{6}(?:\s*[;,]\s*)?)+\]/g;

/**
 * A model's citation anchors made the review's one form: [ev_000017] or [ev_000017; ev_000018].  `known` says whether
 * an id is a record of the review (a short id, ev_17, is widened only when it names one).  An id it does not know is
 * kept as written, for the verification to find (R2).
 * @param {string} text @param {(id: string) => boolean} [known]
 */
export function anchors(text, known = () => true) {
  const id = (/** @type {string} */ digits) => {
    const wide = `ev_${digits.padStart(6, "0")}`;
    return digits.length === 6 || known(wide) ? wide : `ev_${digits}`;
  };
  let t = String(text || "");
  // doubled and full-width brackets, and parentheses holding nothing but ids
  t = t.replace(/(?:\[\[|【|［|\(|（|〔)\s*((?:ev_\d{1,6}\s*(?:[;,，；、]|and|和)?\s*)+)\s*(?:\]\]|】|］|\)|）|〕)/gi,
    (_m, inner) => `[${inner.match(/ev_\d{1,6}/gi).map((/** @type {string} */ x) => id(x.slice(3))).join("; ")}]`);
  // single brackets: their ids widened, their separators one
  t = t.replace(/\[\s*((?:ev_\d{1,6}\s*(?:[;,，；、]|and|和)?\s*)+)\s*\]/gi,
    (_m, inner) => `[${inner.match(/ev_\d{1,6}/gi).map((/** @type {string} */ x) => id(x.slice(3))).join("; ")}]`);
  // a bare id, outside any bracket
  t = t.replace(/(^|[^\[\w;,])\s?\b(ev_\d{1,6})\b(?![\w\]])/g, (m, pre, x) => (/;\s*$/.test(pre) ? m : `${pre}[${id(x.slice(3))}]`));
  // neighbours made one: [ev_1][ev_2], [ev_1] [ev_2]
  t = t.replace(/\[((?:ev_\d{6}(?:; )?)+)\]\s*(?=\[ev_\d{6})/g, "[$1; ").replace(/; \[/g, "; ");
  // a repeated id once
  return t.replace(/\[((?:ev_\d{6}(?:; )?)+)\]/g, (_m, inner) => `[${[...new Set(inner.split("; "))].join("; ")}]`);
}

/** The marks of an unverified sentence the review once wrote (and a draft may still hold), in every language. */
const MARKS = /[［\[](?:unverified|待核实|待核實|未検証|미검증|non vérifié|nicht verifiziert|no verificado|не проверено)[］\]]/i;

/** What a released manuscript may not hold, each with its kind.  Words of the literature that look alike are no leak:
 * EV71 (a virus), "Stage 3" (a cancer's stage), R0 (a resection margin) — only the review's own forms are. */
export const LEAKS = Object.freeze([
  ["evidence id", /\bev_\d+\b/i],
  ["verification mark", MARKS],
  ["internal field", /\b(?:classical_text|source_type|evidence_id|passage_id|trial_registration|key_findings|study_design|full_text_access|metadata_verified)\b/],
  ["internal identifier", /TaoChronos corpus|\btab_\d+_[0-9a-f]{6,}\b|\bcm_[a-z0-9_]+\.\d+\b|\b[a-z][a-z0-9_]*\.\d{3}\.\d{5}\b|\b[a-z][a-z0-9_]*\.c\d{2,3}\b/],
  ["instruction", /\bStage \d{1,2} —|\bReturn (?:JSON|the whole)\b|<\/?(?:evidence|record|previous)\b|\bas an AI(?: language model)?\b|^(?:Here is|Below is) the (?:revised|edited|rewritten|whole)|以下是(?:修改|修订|润色|编辑)后的|根据(?:您|你)(?:提供|给出)的/im],
  ["verification record", /which no search returned|which the screening excluded|is not in the search log|is not in what it cites|states a finding without a citation|its words are not in what it cites|presented as clinical efficacy|failed verification|\bR(?:[0-9]|10)\s*[:：]\s*(?:cites|states|a |an |the |not )/i],
]);

/** The leaks of one text.  @param {string} where @param {string} text @returns {Leak[]} */
export function leaksIn(where, text) {
  const t = String(text || "");
  /** @type {Leak[]} */
  const out = [];
  for (const [kind, re] of /** @type {[string, RegExp][]} */ (/** @type {unknown} */ (LEAKS))) {
    const m = re.exec(t);
    if (m) out.push({ kind, where, excerpt: t.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30).replace(/\s+/g, " ").trim() });
  }
  return out;
}

/**
 * The release gate over a manuscript's parts (each a place and its text, as the reader will read it: citations
 * resolved).  @param {{ where: string, text: string }[]} parts @returns {{ ok: boolean, leaks: Leak[] }}
 */
export function releaseCheck(parts) {
  const leaks = parts.flatMap((p) => leaksIn(p.where, p.text));
  return { ok: leaks.length === 0, leaks };
}

/** A draft's text as the gate reads it before its citations are resolved: the anchors of the review's own records
 * stand for numbers, and are no leak.  @param {string} text @param {(id: string) => boolean} known */
export const resolvedForCheck = (text, known) => String(text || "").replace(ANCHOR, (m) => {
  const ids = m.slice(1, -1).split(/\s*[;,]\s*/);
  return ids.every(known) ? "[1]" : m;
});
