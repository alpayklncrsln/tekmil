import assert from "node:assert/strict";
import { test } from "node:test";
import { compareRows, findRowProblems } from "../src/tasks/row-checks.js";

test("finds changed rows by their key", () => {
  const before = [{ code: "A", price: "10" }, { code: "B", price: "20" }, { code: "C", price: "30" }];
  const after = [{ code: "B", price: "25" }, { code: "A", price: "10" }, { code: "D", price: "40" }];
  assert.deepEqual(compareRows(before, after, "code"), {
    added: [{ code: "D", price: "40" }],
    removed: [{ code: "C", price: "30" }],
    changed: [{ before: { code: "B", price: "20" }, after: { code: "B", price: "25" } }],
  });
});

test("accepts sound rows", () => {
  assert.deepEqual(findRowProblems([{ code: "A" }, { code: "B" }], { key: "code", required: ["code"], minRows: 2 }), []);
});
