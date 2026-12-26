import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import * as z from "zod";
import { Browser } from "../src/browser/browser.js";
import { loadSettings } from "../src/config/settings.js";
import { stepSchema } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";

const OUTPUT_FOLDER = "evidence";

async function capture(browser: Browser, taskPath: string): Promise<boolean> {
  const name = basename(taskPath, ".json");
  const steps = z.array(stepSchema).min(1).parse(JSON.parse(await readFile(taskPath, "utf8")));
  const session = await browser.openSession();
  const startedAt = new Date();
  const report = await runTask(session, steps, true);
  const durationMs = Date.now() - startedAt.getTime();
  await writeFile(join(OUTPUT_FOLDER, `${name}.png`), await session.captureScreenshot(), "base64");
  await writeFile(
    join(OUTPUT_FOLDER, `${name}.report.json`),
    `${JSON.stringify({ startedAt, durationMs, steps, report }, null, 2)}\n`,
  );
  console.log(`${name}: ${report.status} ${report.progress} (${durationMs} ms) ${report.reason ?? ""}`);
  await session.close();
  return report.status === "done";
}

const taskPaths = process.argv.slice(2);
if (!taskPaths.length) throw new Error("Usage: npm run evidence -- <task.json> [...]");

await mkdir(OUTPUT_FOLDER, { recursive: true });
const browser = await Browser.launch(await loadSettings());
try {
  const results = await Promise.all(taskPaths.map((path) => capture(browser, path)));
  if (results.includes(false)) process.exitCode = 1;
} finally {
  await browser.close();
}
