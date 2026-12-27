import assert from "node:assert/strict";
import { test } from "node:test";
import { renderTopic, TOPIC_NAMES, TOPICS } from "../src/mcp/guide.js";
import { stepListSchema, stepSchema, type Step } from "../src/tasks/steps.js";

const MAX_TOPIC_LENGTH = 4_800;
const recipes = TOPIC_NAMES.flatMap((name) => TOPICS[name].recipes as { task: string; steps?: Step[] }[]);

function kindsOf(steps: Step[]): string[] {
  return steps.flatMap((step) => [...Object.keys(step), ...("repeat" in step ? kindsOf(step.repeat.steps) : "when" in step ? kindsOf(step.when.steps) : [])]);
}

function knownKinds(schema: { options?: readonly unknown[]; shape?: object }): string[] {
  return schema.options ? schema.options.flatMap((option) => knownKinds(option as typeof schema)) : Object.keys(schema.shape!);
}

test("gives only recipes that run accepts", () => {
  for (const { task, steps } of recipes) if (steps) assert.ok(stepListSchema.safeParse(steps).success, task);
});

test("shows every kind of step at least once", () => {
  const shown = new Set(recipes.flatMap(({ steps = [] }) => kindsOf(steps)));
  const missing = knownKinds(stepSchema as never).filter((kind) => !shown.has(kind));
  assert.deepEqual(missing, []);
});

test("keeps every topic short", () => {
  for (const name of TOPIC_NAMES) assert.ok(renderTopic(name).length < MAX_TOPIC_LENGTH, `${name}: ${renderTopic(name).length}`);
});
