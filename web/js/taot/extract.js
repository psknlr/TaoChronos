// @ts-check
// 小道 · what a message asks of the memory outright, read by rules (the blueprint's L0: no model, no cost) — 记住…,
// 以后…, 不要再…, 忘掉…, "remember that…", "from now on…", "forget…", and "what do you remember about me?".  Pure.
//
// A command is read sentence by sentence, and only where a sentence begins with it: "记住：我在写温病学的论文。帮我找叶天士的
// 论述" remembers the first sentence and asks the second.  A sentence that asks a question (？, 吗) is a question, not a
// command ("记得桂枝汤的组成吗？").  Words that are commands in other senses are left to the model, which reads the whole
// conversation: 删除 alone is the domain's own (删除芍药 is 桂枝去芍药汤), 忘了 is "I forgot to say", "stop" is this turn's.
// Every command keeps the sentence it was read from: the person's own words, which the record rests on (memory.js).

import { cues } from "./preferences.js";

/** @typedef {import("./memory.js").Layer} Layer */
/** @typedef {{ layer: Layer, text: string, quote: string, key: string, value: string }} Remember */
/** @typedef {{ query: string, quote: string }} Forget */
/** @typedef {{ remember: Remember[], forget: Forget[], forgetAll: string, inspect: boolean }} Commands */

const MOST = 160;        // characters of what is remembered from one command
const SENTENCES = 8;     // read of one message, at most

/** A message's sentences: split after 。！？；!?; and line breaks (a sentence keeps its own end, for the question test).
 * @param {string} text @returns {string[]} */
export function sentences(text) {
  const out = [];
  const re = /[^。！？；!?;\n]+[。！？；!?;]*|[。！？；!?;]+/g;
  for (const m of String(text || "").slice(0, 4000).matchAll(re)) {
    const s = m[0].trim();
    if (s) out.push(s);
    if (out.length >= SENTENCES) break;
  }
  return out;
}

const QUESTION = /(?:[？?]|[吗嗎呢麼么][。.！!]*)\s*$/;
const TAIL = /[，,、；;。.！!～~\s]*(?:吧|哦|噢|啊|呀|哈|嘛|了)?[，,、；;。.！!～~\s]*$/;
/** What a command says, as it is kept: its own end, its particles and its punctuation taken off, at most MOST characters.
 * @param {string} s */
const body = (s) => s.replace(TAIL, "").replace(/^[：:，,、\s]+/, "").slice(0, MOST).trim();

// what the person asks to be remembered
const REMEMBER_ZH = /^(?:请|請|麻烦你|麻煩你|麻烦|麻煩)?(?:你)?(?:帮我|幫我|替我)?(?:记住|記住|记下|記下|记一下|記一下|牢记|牢記|记好|記好)(?:了|一下|啊)?[：:，,、\s]*(.+)$/;
const REMEMBER_EN = /^(?:please\s+|pls\s+)?(?:remember|keep in mind|don'?t forget|make a note)(?:\s+that)?[:,]?\s+(.+)$/i;
// a standing instruction: from now on…
const STANDING_ZH = /^(?:请|請)?(?:你)?(?:记得|記得)?(?:以后|以後|今后|今後|往后|往後|从今以后|從今以後|从今往后|從今往後|从现在(?:开始|起)|從現在(?:開始|起)|今后每次|以后每次|每次)[，,、\s]*(?:请|請|都|一律|你都|你)?\s*(.+)$/;
const STANDING_EN = /^(?:from now on|going forward|in (?:the )?future|always)[,:]?\s+(.+)$/i;
// …and what never to do again
const NEVER_ZH = /^(?:请|請)?(?:你)?(?:以后|以後|今后|今後)?(?:都)?(?:不要|别|別|不用|不必|无须|無須)再(.+)$/;
const NEVER_EN = /^(?:please\s+)?(?:never(?!\s+mind)|don'?t ever|do not ever|please stop (?:using|giving|adding|writing|including|quoting)|stop (?:using|giving|adding|writing|including))\s*(.+)$/i;
// how a kind of task is to be done (a procedure): whenever I ask…
const WHENEVER_ZH = /^(?:每当|每當|凡是|只要|但凡)(?:我)?(?:问|問|让你|讓你|请你|請你|要你|叫你|查|研究|写|寫)(.+)$/;
const WHENEVER_EN = /^whenever (?:i|you)\s+(.+)$/i;
// a preference said of oneself: I prefer… — kept only when it is about the answers (a choice, or the words for them)
const PREFER_ZH = /^(?:我)(?:更|比较|比較|一般|通常)?(?:喜欢|喜歡|偏好|偏爱|偏愛|希望|想要|习惯|習慣)(.+)$/;
const PREFER_EN = /^i(?:\s+would|'d|\s+do)?\s*(?:prefer|like|want|love)\s+(.+)$/i;
const ABOUT_ANSWERS = /回答|回覆|回复|答案|答复|答覆|作答|输出|輸出|引文|引用|原文|古文|译文|譯文|今译|今譯|格式|\banswers?\b|\brepl(?:y|ies)\b|\brespon(?:d|ses?)\b|\boutputs?\b|\bquot(?:e|es|ation|ations)\b|\bcitations?\b|\bformat\b/i;
// a sentence about oneself (what one is, does, has), not about the answers: a cue in it is no preference ("我在写一篇
// 需要表格的论文" is a fact)
const SELF = /^(?:我|本人)(?:正在|在|是|目前|现在|現在|最近|今年|的|有|每|们|們)|^(?:i'm|i am|my|we're|we are|our|i have|i study|i work|i teach|i research)\b/i;
// a project of one's own: kept as a project, which the conversations about it are linked to
const PROJECT = /论文|論文|课题|課題|项目|項目|专著|專著|著作|书稿|書稿|学位|學位|毕业|畢業|写(?:一本|一部|本|部)?(?:关于|關於)?.{0,16}(?:的)?(?:书|書)(?:$|[，,。；;])|\bthesis\b|\bdissertation\b|\bproject\b|\bbook (?:on|about)\b|\bmonograph\b|\bpaper (?:on|about)\b|\bgrant\b/i;
const MINE = /^(?:我|本人)(?:正在|在|目前|现在|現在|最近|今年)?|^(?:i'm|i am|my|we're|we are|our)\b/i;

// what the person asks to be forgotten: 忘掉 / 忘记 at the start — or 删除 / 删掉 / 不要记 with the memory named
const FORGET_ZH = /^(?:请|請|麻烦你|麻煩你)?(?:你)?(?:把|将|將)?(?:忘掉|忘记|忘記|别记|別記|不要记|不要記)(?:住)?(?:关于|關於|有关|有關)?\s*(.+)$/;
const DELETE_ZH = /^(?:请|請)?(?:你)?(?:把|将|將)?(?:删掉|刪掉|删除|刪除|去掉)(?:你)?(?:记住|記住|记得|記得|记下|記下)(?:的)?(?:关于|關於)?\s*(.*)$/;
const FORGET_EN = /^(?:please\s+)?(?:forget|stop remembering|don'?t remember|delete the memory (?:of|about|that))(?:\s+(?:that|about|the fact that))?\s+(.+)$/i;
const ALL_ZH = /^(?:请|請)?(?:你)?(?:把)?(?:忘掉|忘记|忘記|删除|刪除|删掉|刪掉|清除|清空)(?:关于我的|關於我的|你记住的|你記住的|你对我的|你對我的)?(?:所有|全部|一切)(?:的)?(?:记忆|記憶|事|事情|内容|內容)?/;
const ALL_EN = /^(?:please\s+)?(?:forget|delete|erase|clear|wipe)\s+(?:everything|all (?:of )?(?:my |your |the )?memor(?:y|ies)|all you (?:know|remember) about me|what you know about me)/i;
const NOT_A_MEMORY = /^(?:说|說|告诉|告訴|提|讲|講|带|帶|给|給|问|問)/; // 忘记说了 is "I forgot to say"

// asking what is remembered: the page answers it from the memory itself (engine.js), no model asked
const INSPECT = /^(?:请|請)?(?:你)?(?:都|还|還|到底)?(?:记得|記得|记住了|記住了|记了|記了|知道)(?:些)?(?:关于|關於)?我(?:的)?(?:什么|甚麼|什麼|哪些|啥|多少|些什么|些什麼)(?:事|事情|信息|资料|內容|内容)?|^你对我(?:有|都有)?(?:哪些|什么|什麼|多少)?(?:了解|记忆|記憶|印象)|^小道(?:都|还|還)?(?:记得|記得|记住|記住)(?:了)?(?:我的?)?(?:什么|甚麼|哪些)|^what (?:do|did) you (?:remember|know) about me|^what have you (?:remembered|learned|learnt) about me|^show (?:me )?(?:my |your )?memor(?:y|ies)|^what(?:'s| is) in your memory/i;

/**
 * What a message asks of the memory outright (see the module's comment): what to remember (each with its layer, and a
 * preference's name and value where its words name a choice of preferences.js), what to forget (the words that name
 * it), whether to forget everything (the sentence that asked: the page asks the person to confirm, it never does so on
 * a message alone), whether it asks what is remembered.
 * @param {string} text @returns {Commands}
 */
export function commands(text) {
  /** @type {Commands} */
  const out = { remember: [], forget: [], forgetAll: "", inspect: false };
  const all = sentences(text);
  const whole = String(text || "").trim();
  if (whole.length <= 40 && INSPECT.test(whole.replace(/^(?:小道|道乃久)[，,、\s]*/, ""))) out.inspect = true;
  for (const s of all) {
    const asked = QUESTION.test(s);
    const plain = s.replace(/^(?:小道|道乃久)[，,、\s]*/, "");
    if (ALL_ZH.test(plain) || ALL_EN.test(plain)) {
      if (!asked) out.forgetAll = s;
      continue;
    }
    const f = FORGET_ZH.exec(plain) || DELETE_ZH.exec(plain) || FORGET_EN.exec(plain);
    if (f) {
      const query = body(f[1] || "").replace(/(?:这件事|這件事|这条|這條|这一条|的事情?|的记忆|的記憶|这个|這個|这一点|這一點|吧)$/, "").trim();
      if (!asked && query.length >= 2 && !NOT_A_MEMORY.test(query)) out.forget.push({ query, quote: s.slice(0, 240) });
      continue;
    }
    // a question asks; and a message asking what is remembered asks only that
    if (asked || out.inspect) continue;
    const r = remembered(plain, s);
    if (r) out.remember.push(r);
  }
  return out;
}

/** What one sentence asks to be remembered, or null.  @param {string} plain @param {string} sentence @returns {Remember | null} */
function remembered(plain, sentence) {
  const quote = sentence.slice(0, 240);
  /** @type {(layer: Layer, text: string) => Remember} */
  const make = (layer, text) => {
    // a preference whose words name one choice — not under a negation ("不要再用表格" names what is refused, not which
    // form is wanted: preferences.js reads it so) — kept by its name, which the settings and the evidence read
    const c = layer === "preference" || layer === "fact" ? cues(text) : [];
    if (c.length === 1 && (layer === "preference" || ABOUT_ANSWERS.test(text) || !SELF.test(text))) {
      return { layer: "preference", text, quote, key: c[0].key, value: c[0].value };
    }
    // what is said of the answers, if not of one choice, is a preference still
    if (layer === "fact" && !SELF.test(text) && ABOUT_ANSWERS.test(text)) return { layer: "preference", text, quote, key: "", value: "" };
    return { layer, text, quote, key: "", value: "" };
  };
  let m = REMEMBER_ZH.exec(plain) || REMEMBER_EN.exec(plain);
  if (m) {
    const text = body(m[1]).replace(/^to\s+/i, ""); // "remember to translate…": what to do
    if (text.length < 2) return null;
    // remembered of oneself: a project, or a standing instruction said inside the 记住 ("记住：以后用英文回答")
    if (NEVER_ZH.test(text) || NEVER_EN.test(text) || STANDING_ZH.test(text) || STANDING_EN.test(text)) return make("preference", text);
    if (WHENEVER_ZH.test(text) || WHENEVER_EN.test(text)) return make("procedure", text);
    if (MINE.test(text) && PROJECT.test(text)) return make("project", text);
    return make("fact", text);
  }
  if ((m = NEVER_ZH.exec(plain) || NEVER_EN.exec(plain) || STANDING_ZH.exec(plain) || STANDING_EN.exec(plain))) {
    const text = body(plain);
    return m[1] && body(m[1]).length >= 2 ? make("preference", text) : null;
  }
  if ((m = WHENEVER_ZH.exec(plain) || WHENEVER_EN.exec(plain))) {
    const text = body(plain);
    return body(m[1]).length >= 2 ? { layer: "procedure", text, quote, key: "", value: "" } : null;
  }
  if ((m = PREFER_ZH.exec(plain) || PREFER_EN.exec(plain))) {
    const text = body(plain);
    const c = cues(text);
    if (c.length === 1) return { layer: "preference", text, quote, key: c[0].key, value: c[0].value };
    return ABOUT_ANSWERS.test(text) ? { layer: "preference", text, quote, key: "", value: "" } : null;
  }
  return null;
}
