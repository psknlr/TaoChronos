// TaotReviewBench's acceptance (./bench.mjs): its 500 cases in the proposal's proportions, every one passing, and the
// targets the proposal names — met on these cases.  They are engineering targets on scripted cases, not a measure of
// a real model's reviews of real literature (docs/taot.md says what that would take).  Run: node --test tests/review/bench.test.mjs
import assert from "node:assert/strict";
import test from "node:test";

import { report, WANTED } from "./bench.mjs";

test("TaotReviewBench: 500 cases in the proposal's proportions, every one passing", () => {
  assert.equal(report.total, 500);
  for (const [k, n] of Object.entries(WANTED)) assert.equal(report.categories[k].cases, n, k);
  assert.deepEqual(report.failures, []);
});

test("TaotReviewBench: the proposal's acceptance targets", () => {
  const m = report.metrics;
  assert.equal(m.citation_authenticity, 100, "citation identifier authenticity: 100%");
  assert.ok(m.metadata_accuracy >= 99, "verified bibliographic metadata accuracy ≥ 99%");
  assert.ok(m.claim_alignment >= 95, "claim–evidence alignment ≥ 95%");
  assert.ok(m.extraction_accuracy >= 95, "evidence extraction accuracy ≥ 95%");
  assert.ok(m.unsupported_claim_rate <= 1, "unsupported factual claims ≤ 1%");
  assert.equal(m.fabricated_references, 0, "fabricated references: 0");
  assert.equal(m.quota_enforcement, 100, "daily quota enforcement: 100%");
  assert.equal(m.quota_bypasses, 0, "successful quota bypass attempts: 0");
  assert.equal(m.duplicate_execution, 0, "duplicate execution during retries: 0");
  assert.equal(m.unauthorized_access, 0, "unauthorized artifact access: 0");
  assert.ok(m.recovery >= 99, "recoverable workflow completion ≥ 99%");
  assert.ok(m.manuscripts >= 50, "measured over at least fifty finished reviews");
});
