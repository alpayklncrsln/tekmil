import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { startPageServer } from "./support/page-server.js";

const press = (name: string) => `<button onclick="sonuc.textContent += '${name} '">${name}</button>`;
const result = '<p id="sonuc"></p>';
const readResult: Step = { read: { name: "sonuc", selector: "#sonuc" } };

let site: Awaited<ReturnType<typeof startPageServer>>;
let browser: Browser;
let session: Session;

before(async () => {
  site = await startPageServer({
    "/kayan": `<div id="kutu">${press("Alfa")}${press("Beta")}</div>${result}<script>setInterval(() => kutu.insertAdjacentHTML("afterbegin", "<button onclick=\\"sonuc.textContent += 'Yeni '\\">Yeni</button>"), 150)</script>`,
    "/kapali": `<button disabled>Gönder</button>`,
    "/alansiz": `${press("Gönder")}${result}`,
    "/cerceve": `<h1>Dış</h1><iframe src="/ic" width="300" height="100"></iframe><iframe src="/gizli" hidden></iframe>`,
    "/ic": `<p id="yazi">Kart reddedildi</p>`,
    "/gecici": `<iframe src="/giden" width="300" height="100"></iframe>`,
    "/giden": `<p id="yazi">Yükleniyor</p><script>setTimeout(() => yazi.remove(), 1200)</script>`,
    "/gizli": "<p>Gizli yazı</p>",
    "/liste": `<input readonly aria-label="Renk" id="renk"><p id="sonuc"></p><script>renk.onclick = () => setTimeout(() => {
      const list = document.createElement("ul");
      list.innerHTML = "<li role=option>Mavi</li><li role=option>Yeşil</li>";
      list.onclick = ({ target }) => { renk.value = target.textContent; sonuc.textContent = renk.value; list.remove(); };
      document.body.append(list);
    }, 400)</script>`,
  });
  browser = await Browser.launch(settingsSchema.parse({ timing: { elementTimeoutMs: 2_000, waitTimeoutMs: 2_500 } }));
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  site?.close();
});

const run = (path: string, ...steps: Step[]) => runTask(session, [{ goto: site.url + path }, ...steps]);

test("presses the button it was told, although others keep appearing before it", async () => {
  assert.equal((await run("/kayan", { wait: { text: "Yeni" } }, { click: { button: "Beta" } }, readResult)).data?.sonuc, "Beta");
});

test("never calls a disabled button or a missing field a success, and does not go on", async () => {
  const disabled = await run("/kapali", { click: { button: "Gönder" } });
  assert.deepEqual([disabled.status, disabled.progress], ["stopped", "1/2"]);
  const missing = await run("/alansiz", { fill: { Ad: "Ada" } }, { click: { button: "Gönder" } });
  assert.deepEqual([missing.status, missing.progress], ["stopped", "1/3"]);
  assert.equal(await session.callPage("read", { selector: "#sonuc" }), null);
});

test("does not say a text is absent while an embedded frame shows it", async () => {
  const shown = await run("/cerceve", { expect: { absent: "Kart reddedildi" } });
  assert.match(shown.reason!, /should not be on the page/);
  assert.equal((await run("/cerceve", { wait: { text: "Kart reddedildi" } })).status, "done");
  assert.equal((await run("/cerceve", { expect: { absent: "Gizli yazı" } })).status, "done");
  assert.equal((await run("/gecici", { wait: { text: "Yükleniyor" } }, { expect: { absent: "Yükleniyor" } })).status, "done");
});

test("chooses from a list that opens under a read-only field", async () => {
  assert.equal((await run("/liste", { select: { field: "Renk", option: "Yeşil" } }, readResult)).data?.sonuc, "Yeşil");
  assert.equal((await run("/liste", { select: { field: "Renk", option: "Mor" } }, readResult)).status, "stopped");
});
