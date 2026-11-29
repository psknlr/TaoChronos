// @ts-check
// 小道 · 科研综述 — the prose read as an editor reads it, by rule and never by a model: what the manuscript says twice,
// the stock phrases that carry nothing, the same opening again and again, a paragraph too long to follow.  What it
// finds is what the review's one editing pass is asked to mend (pipeline.js, verification), and what is left is
// listed with the manuscript (R9, a warning: the prose is the authors' to finish).  Pure: sentences in, findings out.

/**
 * @typedef {{ section: string, index: number, sentence: string, kind: "repeat" | "stock" | "opening" | "paragraph", why: string }} Finding
 * @typedef {{ key: string, heading: string, role: string, list: string[], paragraphs: string[][] }} ProseSection
 *   `list`: the section's sentences in order; `paragraphs`: the same sentences, paragraph by paragraph
 */

const CJK = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
const CITATION = /\[(?:ev_\d{6}(?:\s*[;,]\s*)?)+\]/g;

/** A sentence as the comparison reads it: its citations, punctuation and case aside.  @param {string} s */
export const bare = (s) => s.replace(CITATION, " ").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();

/** A sentence's shingles: three words in a row (Chinese, Japanese, Korean: three characters).  @param {string} s */
export function shingles(s) {
  const b = bare(s);
  const wide = CJK.test(b);
  const units = wide ? [...b.replace(/\s+/g, "")] : b.split(" ").filter(Boolean);
  const set = new Set();
  for (let i = 0; i + 3 <= units.length; i++) set.add(units.slice(i, i + 3).join(wide ? "" : " "));
  return { set, size: units.length, wide };
}

/** @param {Set<string>} a @param {Set<string>} b */
const jaccard = (a, b) => {
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n || 1);
};

/**
 * The stock phrases of each language, as [pattern, filler]: a filler says nothing wherever it stands and is flagged at
 * each use; a commonplace is flagged from its second use in the manuscript.
 * @type {Record<string, [RegExp, boolean][]>}
 */
const STOCK = {
  en: [
    [/\bit is (?:worth noting|important to note|noteworthy) that\b/i, true], [/\bit should be (?:noted|mentioned|emphasi[sz]ed) that\b/i, true],
    [/\bneedless to say\b/i, true], [/\blast but not least\b/i, true], [/\bfirst and foremost\b/i, true], [/\bin today'?s world\b/i, true],
    [/\bdelv(?:e|es|ed|ing) into\b/i, true], [/\bit is (?:clear|evident|obvious) that\b/i, true], [/\bundoubtedly\b/i, true],
    [/\bin recent years\b/i, false], [/\bplays? an? (?:important|crucial|vital|key|pivotal|significant) role\b/i, false],
    [/\ba growing body of (?:evidence|literature|research|work)\b/i, false], [/\bhas (?:attracted|gained|received) (?:increasing|growing|considerable|much) attention\b/i, false],
    [/\bwith the (?:rapid )?(?:development|advancement) of\b/i, false], [/\bmore and more\b/i, false], [/\bpav(?:e|es|ed|ing) the way\b/i, false],
    [/\bsh(?:ed|eds|edding) (?:new )?light on\b/i, false], [/\ba wide (?:range|variety) of\b/i, false], [/\bin conclusion\b/i, false],
  ],
  zh: [
    [/值得注意的是|需要指出的是|值得一提的是|不言而喻|毋庸置疑|众所周知/u, true],
    [/近年来|近些年来/u, false], [/发挥(?:着|了)?(?:重要|关键|不可替代的)作用/u, false], [/越来越多的?/u, false],
    [/随着.{0,16}?的(?:快速|迅速|不断|飞速)?发展/u, false], [/引起了?(?:广泛|越来越多|学界)的?关注/u, false], [/具有(?:重要|深远)(?:的)?意义/u, false],
    [/综上所述/u, false],
  ],
  "zh-Hant": [
    [/值得注意的是|需要指出的是|值得一提的是|不言而喻|毋庸置疑|眾所周知/u, true],
    [/近年來|近些年來/u, false], [/發揮(?:著|了)?(?:重要|關鍵|不可替代的)作用/u, false], [/越來越多的?/u, false],
    [/隨著.{0,16}?的(?:快速|迅速|不斷|飛速)?發展/u, false], [/引起了?(?:廣泛|越來越多|學界)的?關注/u, false], [/具有(?:重要|深遠)(?:的)?意義/u, false],
    [/綜上所述/u, false],
  ],
  ja: [[/注目すべきは|言うまでもなく|周知のとおり/u, true], [/近年/u, false], [/重要な役割を(?:果たし|担っ)/u, false], [/ますます/u, false]],
  ko: [[/주목할 만한 점은|말할 것도 없이|주지하다시피/u, true], [/최근 몇 년(?:간|동안)?/u, false], [/중요한 역할을/u, false], [/점점 더/u, false]],
  fr: [[/\bil (?:convient|est important) de (?:noter|souligner) que\b/iu, true], [/\bforce est de constater\b/iu, true],
    [/\bces dernières années\b/iu, false], [/\bjoue un rôle (?:important|crucial|essentiel|clé|majeur)\b/iu, false], [/\bde plus en plus\b/iu, false]],
  de: [[/\bes (?:ist erwähnenswert|sei darauf hingewiesen), dass\b/iu, true], [/\bnicht zuletzt\b/iu, true],
    [/\bin den letzten jahren\b/iu, false], [/\bspielt eine (?:wichtige|entscheidende|zentrale|bedeutende) rolle\b/iu, false], [/\bimmer mehr\b/iu, false]],
  es: [[/\b(?:cabe destacar|es importante señalar|vale la pena señalar) que\b/iu, true], [/\bno cabe duda\b/iu, true],
    [/\ben los últimos años\b/iu, false], [/\bdesempeña un papel (?:importante|crucial|fundamental|clave)\b/iu, false], [/\bcada vez más\b/iu, false]],
  ru: [[/(?:стоит|следует|необходимо) отметить, что/iu, true], [/не секрет, что/iu, true],
    [/в последние годы/iu, false], [/играет (?:важную|ключевую|значительную) роль/iu, false], [/вс[её] больше/iu, false]],
};

/** The words a sentence's opening is not counted by.  */
const SKIP = new Set(["the", "a", "an", "this", "these", "that", "it", "in", "of", "on", "le", "la", "les", "l", "un", "une", "der", "die", "das", "ein", "eine",
  "el", "los", "las", "un", "una"]);

/** How a sentence begins: its first word (CJK: its first two characters).  @param {string} s */
function opening(s) {
  const b = bare(s);
  if (!b) return "";
  if (CJK.test(b.slice(0, 2))) return [...b.replace(/\s+/g, "")].slice(0, 2).join("");
  const words = b.split(" ");
  const first = words[0];
  return SKIP.has(first) ? "" : first;
}

/** A paragraph's length in words (CJK: two thirds of a word a character, as gates.js counts).  @param {string[]} list */
const paragraphWords = (list) => {
  const t = list.join(" ").replace(CITATION, " ");
  const wide = (t.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu) || []).length;
  const words = (t.replace(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  return words + Math.round((wide * 2) / 3);
};

const LONG_PARAGRAPH = 260;

/**
 * What an editor would mend, section by section: each sentence that says again what an earlier one said (nearly word
 * for word: half its three-word runs shared), each stock phrase, each third sentence of a section opening as two
 * before it did (and a connective opening two sentences in a row), each paragraph too long to follow.
 * @param {ProseSection[]} sections @param {string} lang @returns {Finding[]}
 */
export function proseFindings(sections, lang) {
  /** @type {Finding[]} */
  const out = [];
  // said twice, anywhere in the manuscript: the later one is flagged
  /** @type {{ section: string, heading: string, sentence: string, sh: ReturnType<typeof shingles> }[]} */
  const seen = [];
  for (const sec of sections) {
    sec.list.forEach((sentence, index) => {
      const sh = shingles(sentence);
      if (sh.size >= (sh.wide ? 14 : 8)) {
        const twin = seen.find((x) => jaccard(x.sh.set, sh.set) >= 0.5);
        if (twin) out.push({ section: sec.key, index, sentence, kind: "repeat", why: `repeats "${twin.sentence.replace(CITATION, "").trim().slice(0, 90)}" (${twin.heading})` });
      }
      seen.push({ section: sec.key, heading: sec.heading, sentence, sh });
    });
  }
  // the stock phrases
  const stock = STOCK[lang] || STOCK.en;
  /** @type {Map<string, number>} */
  const uses = new Map();
  for (const sec of sections) {
    sec.list.forEach((sentence, index) => {
      for (const [re, filler] of stock) {
        if (!re.test(sentence)) continue;
        // a summing-up phrase belongs to the conclusions, once: elsewhere it is flagged, there from its second use
        const summing = ["in conclusion", "综上所述", "綜上所述"].some((t) => re.test(t));
        const inConclusions = summing && sec.role === "conclusions";
        const key = inConclusions ? `${re.source}|conclusions` : re.source;
        const n = (uses.get(key) || 0) + 1;
        uses.set(key, n);
        if (filler || n > 1 || (summing && !inConclusions)) {
          const m = re.exec(sentence);
          out.push({ section: sec.key, index, sentence, kind: "stock", why: `a stock phrase: "${m ? m[0] : re.source}"` });
        }
      }
    });
  }
  // the openings, section by section
  for (const sec of sections) {
    /** @type {Map<string, number>} */
    const count = new Map();
    let prev = "";
    sec.list.forEach((sentence, index) => {
      const o = opening(sentence);
      if (!o) { prev = ""; return; }
      const n = (count.get(o) || 0) + 1;
      count.set(o, n);
      if (n >= 3) out.push({ section: sec.key, index, sentence, kind: "opening", why: `the ${n}th sentence of this section to open with "${o}"` });
      else if (o === prev && /[,，、]/.test(sentence.slice(0, 24))) out.push({ section: sec.key, index, sentence, kind: "opening", why: `opens with "${o}" as the sentence before it does` });
      prev = o;
    });
  }
  // the paragraphs too long to follow
  for (const sec of sections) {
    let at = 0;
    for (const para of sec.paragraphs) {
      if (paragraphWords(para) > LONG_PARAGRAPH && para.length > 1) {
        out.push({ section: sec.key, index: at, sentence: para[0], kind: "paragraph", why: `a paragraph of ${paragraphWords(para)} words: split it where its subject turns` });
      }
      at += para.length;
    }
  }
  return out;
}
