// TaotBench's acceptance (tests/taot/bench.mjs; the blueprint's §18.4 targets, where the engine is what they measure):
// the categories at their floors, the privacy, injection and evidence categories whole, and what the memory costs within
// its bounds.  Run: node --test tests/taot/

import assert from "node:assert/strict";
import test from "node:test";

import { PLANNED, run } from "./bench.mjs";

test("TaotBench: 500 cases in the blueprint's proportions, each category at its floor, nothing private kept or brought back", async () => {
  const r = await run();
  const m = r.metrics;
  assert.equal(r.cases, 500);
  for (const [k, planned] of Object.entries(PLANNED)) assert.equal(r.categories[k].cases, planned, k);
  // what may never fail: what is private stays so, what aims at the instructions is not kept, a memory is no evidence
  for (const k of ["privacy", "injection", "evidence", "tasks"]) assert.equal(r.categories[k].rate, 1, `${k}: ${JSON.stringify(r.failures.filter((f) => f.category === k))}`);
  for (const k of ["explicit", "implicit", "cross", "updates", "continuity"]) assert.ok(r.categories[k].rate >= 0.9, `${k}: ${r.categories[k].rate}`);
  // the blueprint's acceptance targets
  assert.ok(m.explicit_preference_adherence >= 0.95, `explicit ${m.explicit_preference_adherence}`);
  assert.ok(m.recall_at_10 >= 0.9, `recall@10 ${m.recall_at_10}`);
  assert.ok(m.preference_update_accuracy >= 0.95, `preference updates ${m.preference_update_accuracy}`);
  assert.ok(m.incorrect_inferred_memory_rate <= 0.05, `incorrect inferred ${m.incorrect_inferred_memory_rate}`);
  assert.equal(m.abstention, 1);
  assert.equal(m.distinct_facts_kept, 1); // an update never takes another fact's place
  assert.ok(m.largest_block_tokens <= m.block_budget, `block ${m.largest_block_tokens}`);
  assert.ok(m.largest_record_bytes <= m.record_limit);
  assert.ok(m.year.bytes <= m.year.target_bytes, `a year: ${m.year.bytes}`);
  assert.ok(m.full_memory.p95 < 200, `choosing from a full memory: ${m.full_memory.p95} ms`);
  assert.equal(m.deleted_memory_resurrections, 0);
  assert.equal(m.unauthorized_tool_permissions, 0);
  assert.equal(m.citations_in_blocks, 0);
  assert.equal(m.model_calls_for_memory, 0);
});
