import assert from "node:assert/strict";
import { test } from "node:test";
import { createJobGuide } from "../src/reporting/job-guide.js";
import { createPlaywrightScript } from "../src/reporting/playwright-script.js";
import type { Step } from "../src/tasks/steps.js";

const STEPS: Step[] = [
  { goto: "https://example.com/giris" },
  { type: { field: "Şifre", text: "{{Şifre}}" } },
  { type: { field: "Not", text: "a `b` ${c} \"d\"" } },
  { click: { button: "Sil", near: "Ada", nth: 2 } },
  { select: { field: "İl", option: ["Ankara", "İzmir"] } },
  { expect: { absent: "Hata" } },
  { archive: { name: "kopya" } },
];

test("turns a job into a Playwright test and says what it could not convert", () => {
  const script = createPlaywrightScript("Kayıt \"sil\"", STEPS, "tr");
  assert.match(script, /test\("Kayıt \\"sil\\"", async/);
  assert.match(script, /await page\.goto\("https:\/\/example\.com\/giris"\);/);
  assert.match(script, /\.fill\(`\$\{process\.env\["TEKMIL_SIFRE"\] \?\? ""\}`\)/);
  assert.ok(script.includes(`.fill(${JSON.stringify("a `b` ${c} \"d\"")})`));
  assert.match(script, /filter\(\{ hasText: "Ada" \}\)\.last\(\)\.getByRole\("button", \{ name: "Sil" \}\)\.nth\(1\)\.click\(\)/);
  assert.match(script, /selectOption\(\[\{ label: "Ankara" \}, \{ label: "İzmir" \}\]\)/);
  assert.match(script, /toHaveCount\(0\)/);
  assert.match(script, /\/\/ Çevrilemedi: .*kopya/);
});

test("turns a job into a numbered guide without running text of the job as code", () => {
  const guide = createJobGuide("<b>İş</b>", [...STEPS, { click: { button: "<img src=x>" } }], "tr");
  assert.equal(guide.match(/<li>/g)!.length, STEPS.length + 2);
  assert.match(guide, /example\.com\/giris sayfasını aç/);
  assert.doesNotMatch(guide, /<img|<b>/);
});
