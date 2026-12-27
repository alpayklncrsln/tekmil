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
import type { Step } from "../src/tasks/steps.js";
import { runTask } from "../src/tasks/task-runner.js";

const SLOW_SCRIPT_MS = 3_000;
const rowsOf = (page: number) => [1, 2].map((row) => `<tr><td>Satır ${page}.${row}</td></tr>`).join("");
const renderList = (page: number) => `<table><tr><th>Ad</th></tr>${rowsOf(page)}</table>${page < 3 ? `<a rel="next" aria-label="Next »" href="/list?page=${page + 1}">›</a>` : ""}`;

const FEED = `<div id="cards"></div><script>
  let next = 1, busy = false;
  const more = async () => {
    if (busy || next > 3) return;
    busy = true;
    try {
      const names = await (await fetch("/items/" + location.search.slice(1) + "/" + next)).json();
      cards.insertAdjacentHTML("beforeend", names.map((name) => "<article style='height:300px'><h3>" + name + "</h3></article>").join(""));
      next++;
    } catch {}
    busy = false;
  };
  addEventListener("scroll", () => { if (scrollY + innerHeight > document.body.scrollHeight - 100) more(); });
  more();
</script>`;

let server: Server;
let address: string;
let browser: Browser;
let session: Session;
let directory: string;
let requests: string[] = [];

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-shaky-"));
  server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url!, "http://localhost");
    requests.push(pathname);
    const attempts = requests.filter((path) => path === pathname).length;
    if (pathname === "/dead" || (pathname === "/dropped" && attempts === 1)) return void request.socket.destroy();
    if (pathname === "/slow.js") return void setTimeout(() => response.end(""), SLOW_SCRIPT_MS);
    if (pathname === "/never.js") return;
    const [, kind, page] = /^\/items\/(\w+)\/(\d)$/.exec(pathname) ?? [];
    if (kind && page === "2" && (kind === "never" || attempts === 1)) return void response.writeHead(kind === "empty" ? 200 : 429).end();
    if (kind) return void response.end(JSON.stringify([1, 2, 3, 4].map((item) => `Kart ${page}.${item}`)));
    if (pathname === "/feed") return void response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(FEED);
    const script = { "/half": "/slow.js", "/stuck": "/never.js" }[pathname];
    const head = script ? `<script src="${script}"></script>` : "";
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><title>Liste</title>${head}${renderList(Number(searchParams.get("page") ?? 1))}`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await Browser.launch(settingsSchema.parse({ data: { directory }, timing: { navigationTimeoutMs: 2_000 } }));
});
beforeEach(async () => {
  requests = [];
  session = await browser.openSession();
});
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  server?.close();
  server?.closeAllConnections();
  await rm(directory, { recursive: true, force: true });
});

const countRows: Step = { script: { name: "rows", code: "return document.querySelectorAll('td').length" } };
const collect = (next: object): Step => ({ collect: { name: "liste", table: 1, next } } as Step);

test("opens a page again when the connection drops for a moment", async () => {
  const { status, data } = await runTask(session, [{ goto: `${address}/dropped` }, countRows]);
  assert.equal(status, "done");
  assert.equal(String(data!.rows), "2");
});

test("gives up after the second failure and says why", async () => {
  const { status, reason } = await runTask(session, [{ goto: `${address}/dead` }, countRows]);
  assert.equal(status, "stopped");
  assert.match(reason!, /Step 1: Cannot open the page/);
});

test("waits for a page whose content is held back by a slow script", async () => {
  const { data, notes } = await runTask(session, [{ goto: `${address}/half` }, countRows]);
  assert.equal(String(data!.rows), "2");
  assert.equal(notes, undefined);
});

test("names the page that never finished loading", async () => {
  const { notes } = await runTask(session, [{ goto: `${address}/stuck` }]);
  assert.match(notes!.join(), /\/stuck was still loading after 4 s; .*incomplete/);
});

test("follows a next control by the sign it shows, although its hidden name differs", async () => {
  for (const name of ["›", "Next »"]) {
    const { data } = await runTask(session, [{ goto: `${address}/list` }, collect({ link: name })]);
    assert.match(String((data!.liste as string[])[0]), /^6 rows from 3 pages$/);
  }
});

test("says so when the next control is not on the first page", async () => {
  const { data } = await runTask(session, [{ goto: `${address}/list` }, collect({ link: "Sonraki" })]);
  assert.match(String((data!.liste as string[])[0]), /^2 rows from 1 pages \(only this page: .*Sonraki.* is not on it/);
});

const collectFeed = async (kind: string) => {
  const { data } = await runTask(session, [{ goto: `${address}/feed?${kind}` }, { collect: { name: "kartlar", rows: "article", columns: { name: "h3" }, next: "scroll" } }]);
  return (data!.kartlar as string[])[0];
};

test("asks an endless list again when the site refuses or answers with nothing", async () => {
  for (const kind of ["busy", "empty"]) assert.match(await collectFeed(kind), /^12 rows from 3 pages$/, kind);
});

test("says that rows may be missing when an endless list never answers", async () => {
  assert.match(await collectFeed("never"), /^4 rows from 1 pages \(stopped: the site did not answer .*rows may be missing\)$/);
});
