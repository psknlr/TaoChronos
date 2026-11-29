// 小道's learned preferences as the person reads them (engine.js shown()): in the page's language — here English, the
// page loaded with ?lang=en — in the settings, the preference prompt and the "what do you remember about me" reply,
// while the record keeps describe()'s Chinese, the words its instructions are written in.  (A file of its own: the
// page's language is chosen once, as i18n.js is loaded.)
import assert from "node:assert/strict";
import test from "node:test";

globalThis.location = /** @type {any} */ ({ search: "?lang=en" });
const { shown } = await import("../../web/js/taot/engine.js");
const { describe, PREFERENCES } = await import("../../web/js/taot/preferences.js");

test("a learned preference is shown in the page's language, and its record keeps the Chinese", () => {
  assert.equal(shown("answer.length", "brief"), "Answer length: short, conclusion first");
  assert.equal(shown("answer.language", "ja"), "Answer language: Japanese");
  assert.equal(describe("answer.length", "brief"), "回答篇幅：简短，先给结论");
  for (const [key, c] of Object.entries(PREFERENCES)) {
    for (const value of c.values) assert.doesNotMatch(shown(key, value), /[㐀-鿿]/, `${key} = ${value} has no English`);
  }
  assert.equal(shown("no.such", "x"), "no.such: x"); // a key the page does not know, as describe() writes it
});
