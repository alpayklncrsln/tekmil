import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Browser } from "../src/browser/browser.js";
import { settingsSchema } from "../src/config/settings.js";
import { findNextTime, parseDays, parseTimes } from "../src/schedule.js";
import { notify } from "../src/shared/notifier.js";
import { startPageServer } from "./support/page-server.js";

const CLI = fileURLToPath(new URL("../src/cli.js", import.meta.url));

let site: Awaited<ReturnType<typeof startPageServer>>;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-unattended-"));
  site = await startPageServer({ "/": "<h1>Merhaba</h1><button onclick=\"document.body.style.background = 'teal'\">Boya</button>", "/haber": "ok" });
  await writeFile(join(directory, "config.json"), JSON.stringify({ notifications: { desktop: false, url: `${site.url}/haber` } }));
  await writeFile(join(directory, "is.json"), JSON.stringify([{ goto: `${site.url}/` }, { click: { button: "Boya" } }, { read: { name: "baslik", selector: "h1" } }]));
});
after(async () => {
  site?.close();
  await rm(directory, { recursive: true, force: true });
});

function runCli(...input: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...input], { cwd: directory, env: { ...process.env, TEKMIL_CONFIG: join(directory, "config.json") } }, (error, stdout, stderr) => {
      resolve({ code: Number(error?.code ?? 0), output: stdout + stderr });
    });
  });
}

test("finds the next time on the clock, also across days and weeks", () => {
  const friday = new Date(2026, 0, 2, 10, 0);
  const next = (times: string, days = "") => findNextTime(parseTimes(times), days ? parseDays(days) : [], friday);
  assert.deepEqual(next("09:00,18:30"), new Date(2026, 0, 2, 18, 30));
  assert.deepEqual(next("9:00"), new Date(2026, 0, 3, 9, 0));
  assert.deepEqual(next("10:00", "fri"), new Date(2026, 0, 9, 10, 0));
  assert.deepEqual(next("08:00", "mon,wed"), new Date(2026, 0, 5, 8, 0));
  assert.throws(() => parseTimes("25:00"), /not a time/);
  assert.throws(() => parseDays("gun"), /not a day/);
});

test("runs any job at its time and sends the outcome to the user's address", async () => {
  site.received.length = 0;
  const soon = new Date(Date.now() + 61_000);
  const time = `${String(soon.getHours()).padStart(2, "0")}:${String(soon.getMinutes()).padStart(2, "0")}`;
  const { code, output } = await runCli("is.json", "--at", time, "--times", "1", "--notify");
  assert.equal(code, 0, output);
  assert.match(output, /^next run /m);
  assert.match(output, /PASS is 3\/3\n  baslik: Merhaba/, output);
  assert.deepEqual(site.received, ["PASS is 3/3\n  baslik: Merhaba"]);
});

test("explains schedules that cannot work", async () => {
  assert.match((await runCli("is.json", "--every", "1")).output, /needs a job with a `collect` step/);
  assert.match((await runCli("is.json", "--every", "1", "--at", "09:00")).output, /either --every or --at/);
  assert.match((await runCli("is.json", "--on", "mon")).output, /--on needs --at/);
});

test("says when a notification could not be sent", async () => {
  assert.deepEqual(await notify(["x"], { desktop: false, url: `${site.url}/yok` }), ["notification failed: the address answered 404"]);
});

test("records a video that a browser can play and search", async () => {
  const { code, output } = await runCli("is.json", "--video", "film.webm");
  assert.equal(code, 0, output);
  const film = await readFile(join(directory, "film.webm"));
  const browser = await Browser.launch(settingsSchema.parse({}));
  try {
    const session = await browser.openSession();
    const played = await session["evaluate"](`new Promise((resolve) => {
      const video = document.createElement("video");
      const colorAt = (time) => new Promise((shown) => {
        video.onseeked = () => {
          const canvas = Object.assign(document.createElement("canvas"), { width: video.videoWidth, height: video.videoHeight });
          const context = canvas.getContext("2d");
          context.drawImage(video, 0, 0);
          shown([...context.getImageData(video.videoWidth - 20, video.videoHeight - 20, 1, 1).data]);
        };
        video.currentTime = time;
      });
      video.onerror = () => resolve({ error: video.error.message });
      video.onloadeddata = async () => resolve({ width: video.videoWidth, duration: video.duration, last: await colorAt(video.duration - 0.1) });
      video.src = "data:video/webm;base64,${film.toString("base64")}";
    })`) as { error?: string; width: number; duration: number; last: number[] };
    assert.equal(played.error, undefined);
    assert.ok(played.width >= 640 && played.duration >= 1.5, JSON.stringify(played));
    assert.ok(played.last[0] < 40 && played.last[1] > 90 && played.last[2] > 90, JSON.stringify(played));
  } finally {
    await browser.close();
  }
});
