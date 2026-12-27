import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { stepListSchema, type Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";
import { sleep } from "../src/shared/time.js";

const ANSWER_MS = 500;
const settings = settingsSchema.parse({ timing: { elementTimeoutMs: 700 } });

let server: Server;
let address: string;
let browser: Browser;
let session: Session;
let directory: string;
let open = 0;
let mostOpen = 0;
let visits: string[] = [];

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-together-"));
  server = createServer(async (request, response) => {
    const { pathname, searchParams } = new URL(request.url!, "http://localhost");
    if (pathname === "/favicon.ico") return void response.writeHead(204).end();
    visits.push(request.url!);
    mostOpen = Math.max(mostOpen, ++open);
    await sleep(ANSWER_MS);
    open--;
    if (pathname.startsWith("/busy") && open > 0) return void response.writeHead(429, { "content-type": "text/html" }).end("<p id=\"ad\">Çok sık istek</p>");
    const language = searchParams.get("lang") ?? /lang=(\w+)/.exec(request.headers.cookie ?? "")?.[1] ?? "yok";
    if (pathname === "/shaky" && visits.filter((url) => url === "/shaky").length < 3) return void request.socket.destroy();
    const content = pathname === "/empty" ? "" : `<p id="ad">Sayfa ${pathname.slice(1)}</p>`;
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "set-cookie": `lang=${language}` })
      .end(`<!doctype html><title>${pathname}</title>${content}<p id="dil">${language}</p><button onclick="sessionStorage.kim='ben'">Gir</button><p id="kim"></p>${["bir", "iki", "uc", "dort", "bes"].map((name) => `<button onclick="secilen.textContent='${name}'">${name}</button>`).join("")}<p id="secilen"></p><script>kim.textContent = sessionStorage.kim ?? "kimse"</script>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await Browser.launch({ ...settings, data: { directory } });
});
beforeEach(async () => {
  open = mostOpen = 0;
  visits = [];
  session = await browser.openSession();
});
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  server?.close();
  server?.closeAllConnections();
  await rm(directory, { recursive: true, force: true });
});

const readPage = (path: string, name: string, selector = "#ad"): Step[] => [{ goto: `${address}${path}` }, { read: { name, selector } }];
const pages = (count: number) => Array.from({ length: count }, (_, index) => readPage(`/${index + 1}`, `s${index + 1}`)).flat();

test("reads independent pages at the same time, in order and in less time", async () => {
  const startedAt = Date.now();
  const report = await runTask(session, pages(9));
  const took = Date.now() - startedAt;
  assert.equal(report.status, "done");
  assert.equal(report.progress, "18/18");
  assert.deepEqual(report.data, Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`s${index + 1}`, `Sayfa ${index + 1}`])));
  assert.equal(report.url, `${address}/9`);
  assert.ok(mostOpen > 1 && mostOpen <= 4, String(mostOpen));
  assert.ok(took < 9 * ANSWER_MS, String(took));
  assert.equal(visits.length, 9);
});

test("opens the first page of a site alone, so that its choices hold on the others", async () => {
  const { data } = await runTask(session, [...readPage("/bir?lang=tr", "a", "#dil"), ...readPage("/iki", "b", "#dil"), ...readPage("/uc", "c", "#dil"), ...readPage("/dort", "d", "#dil")]);
  assert.deepEqual(data, { a: "tr", b: "tr", c: "tr", d: "tr" });
  assert.equal(visits[0], "/bir?lang=tr");
});

test("one page that fails does not cost the others", async () => {
  const report = await runTask(session, [...pages(2), ...readPage("/empty", "bos"), ...readPage("/4", "s4")]);
  assert.equal(report.status, "stopped");
  assert.equal(report.progress, "7/8");
  assert.deepEqual(report.data, { s1: "Sayfa 1", s2: "Sayfa 2", s4: "Sayfa 4" });
  assert.match(report.reason!, /^Step 6: Nothing to read .*send only step 6 again, starting with its goto/);
  assert.equal(report.url, `${address}/empty`);
});

test("gives a page that did not open another chance and ends on the last page", async () => {
  const report = await runTask(session, [...pages(1), ...readPage("/shaky", "sonunda"), ...readPage("/3", "s3")]);
  assert.equal(report.status, "done");
  assert.deepEqual(report.data, { s1: "Sayfa 1", sonunda: "Sayfa shaky", s3: "Sayfa 3" });
  assert.equal(report.url, `${address}/3`);
});

test("stays in one tab on a site where something was done", async () => {
  const report = await runTask(session, [{ goto: `${address}/giris` }, { click: { button: "Gir" } }, ...readPage("/1", "a", "#kim"), ...readPage("/2", "b", "#kim"), ...readPage("/3", "c", "#kim")]);
  assert.deepEqual(report.data, { a: "ben", b: "ben", c: "ben" });
  assert.equal(mostOpen, 1);
  mostOpen = 0;
  await runTask(session, pages(3));
  assert.equal(mostOpen, 1);
});

test("keeps the order when a page is opened again to see a change", async () => {
  await runTask(session, [...readPage("/1", "once"), ...readPage("/2", "arada"), ...readPage("/1", "sonra")]);
  assert.deepEqual(visits, ["/1", "/2", "/1"]);
  assert.equal(mostOpen, 1);
});

test("keeps the chosen screen on every page by staying in one tab", async () => {
  const width: Step = { script: { name: "en", code: "return screen.width" } };
  const { data } = await runTask(session, [{ screen: "phone" }, { goto: `${address}/1` }, width, { goto: `${address}/2` }, width]);
  assert.ok(Number(data!.en) < 500);
  assert.equal(mostOpen, 1);
});

test("repeats reading steps for many values at the same time", async () => {
  const values = ["bir", "iki", "uc", "dort", "bes", "alti"];
  const { status, attempts } = await runTask(session, [{ repeat: { values, steps: [{ goto: `${address}/{{value}}` }, { read: { name: "ad", selector: "#ad" } }] } }]);
  assert.equal(status, "done");
  assert.deepEqual(attempts![0].data, values.map((value, index) => ({ attempt: index + 1, ad: `Sayfa ${value}` })));
  assert.ok(mostOpen > 1);
});

test("looks things up with clicks at the same time only when told that nothing is sent", async () => {
  const lookUp = (lookupOnly: boolean): Step => ({ repeat: { values: ["bir", "iki", "uc", "dort", "bes"], lookupOnly, steps: [{ goto: `${address}/ayni?{{value}}` }, { click: { button: "{{value}}" } }, { read: { name: "secilen", selector: "#secilen" } }] } });
  const expected = ["bir", "iki", "uc", "dort", "bes"].map((secilen, index) => ({ attempt: index + 1, secilen }));
  const oneByOne = await runTask(session, [lookUp(false)]);
  assert.deepEqual([oneByOne.status, oneByOne.attempts![0].data, mostOpen], ["done", expected, 1]);
  const together = await runTask(session, [lookUp(true)]);
  assert.deepEqual([together.status, together.attempts![0].data], ["done", expected]);
  assert.ok(mostOpen > 1);
});

test("refuses to send forms at the same time", () => {
  const steps = [{ repeat: { times: 2, lookupOnly: true, steps: [{ goto: address }, { submit: { on: { button: "Gir" }, result: "r" } }] } }];
  assert.match(stepListSchema.safeParse(steps).error!.message, /lookupOnly/);
});

test("slows down when the site says that there are too many visits", async () => {
  const steps = Array.from({ length: 6 }, (_, index) => readPage(`/busy${index}`, `s${index}`)).flat();
  const report = await runTask(session, steps);
  assert.equal(report.status, "done", report.reason);
  assert.deepEqual(report.data, Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`s${index}`, `Sayfa busy${index}`])));
  mostOpen = 0;
  await runTask(session, steps);
  assert.equal(mostOpen, 1);
});

test("can be turned off", async () => {
  await session.close();
  session = await browser.openSession({ ...settings, parallel: { ...settings.parallel, pages: 1 } });
  await runTask(session, pages(3));
  assert.equal(mostOpen, 1);
});
