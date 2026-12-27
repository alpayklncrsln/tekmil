import assert from "node:assert/strict";
import { test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import { settingsSchema } from "../src/config/settings.js";

const launchWith = (executablePath: string) => Browser.launch(settingsSchema.parse({ browser: { executablePath } }));

test("a browser that closes at once is reported immediately with its own message", async () => {
  const startedAt = Date.now();
  await assert.rejects(launchWith(process.execPath), /closed right after it was started \(exit code 9\)\. Its last messages:[\s\S]*bad option/);
  assert.ok(Date.now() - startedAt < 5_000);
});

test("a missing browser file is named in the error", async () => {
  await assert.rejects(launchWith("no-such-browser"), /no-such-browser/);
});
