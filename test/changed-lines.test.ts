import assert from "node:assert/strict";
import { test } from "node:test";
import { omitRepeated } from "../src/tasks/page-view.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { createPlainSession } from "./support/plain-session.js";

const PRODUCTS = Array.from({ length: 60 }, (_, index) => `Product ${index} | ${100 + index} TL | in stock [button: Add to cart]`);
const FOOTER = Array.from({ length: 10 }, (_, index) => `Footer line ${index}`);
const showShop = (items: number, total: number, products = PRODUCTS) => ["# Shop", `Cart (${items})`, ...products, `Total: ${total} TL`, ...FOOTER].join("\n");

const EMPTY_CART = showShop(0, 0);
const FULL_CART = showShop(1, 100);
const CHANGES = ["… (first 1 lines as in the last view)", "Cart (1)", "… (60 lines as in the last view)", "Total: 100 TL", "… (last 10 lines as in the last view)"].join("\n");

const open: Step = { goto: "https://example.com/" };
const fail: Step = { wait: { text: "missing", timeoutMs: 1 } };

async function failAfter(steps: Step[]): Promise<string | undefined> {
  let view = EMPTY_CART;
  const session = createPlainSession(() => view);
  await runTask(session, steps);
  view = FULL_CART;
  return (await runTask(session, [fail])).view;
}

test("sends only the changed lines when the top and the bottom of a page change", () => {
  assert.equal(omitRepeated(EMPTY_CART, FULL_CART), CHANGES);
});

test("says that lines are gone, so that the rest is not taken for the whole page", () => {
  const fewer = showShop(0, 0, PRODUCTS.toSpliced(20, 3));
  assert.match(omitRepeated(EMPTY_CART, fewer), /^… \(first 22 lines .*\)\n… \(3 lines of the last view are gone here\)\n… \(last 48 lines .*\)$/);
});

test("never loses a new line and never makes a view longer", () => {
  for (let step = 1; step < 60; step++) {
    const products = PRODUCTS.flatMap((line, index) => (index % step === 0 ? [`${line} new`] : index % 7 === step % 7 ? [] : [line]));
    const view = showShop(step, step, products);
    const shortened = omitRepeated(EMPTY_CART, view);
    const known = new Set(EMPTY_CART.split("\n"));
    const shown = new Set(shortened.split("\n"));
    assert.ok(shortened.length <= view.length);
    assert.deepEqual(view.split("\n").filter((line) => !known.has(line) && !shown.has(line)), []);
  }
});

test("does not send a page again that `read` has just shown", async () => {
  assert.equal(await failAfter([open, { read: { name: "page" } }]), CHANGES);
});

test("does not repeat in the view at the end what `read` shows in the same report", async () => {
  const { data, view } = await runTask(createPlainSession(() => EMPTY_CART), [open, { read: { name: "page" } }, fail]);
  assert.equal(data!.page, EMPTY_CART);
  assert.equal(view, "… (first 73 lines as in the last view)");
});

test("sends the whole page when `read` showed only a part of it or saved it elsewhere", async () => {
  assert.equal(await failAfter([open, { read: { name: "page", maxLength: 100 } }]), FULL_CART);
  assert.equal(await failAfter([{ repeat: { times: 1, steps: [open, { read: { name: "page" } }] } }]), FULL_CART);
});
