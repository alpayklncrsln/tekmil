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

const week = (first: number) => `<tr>${Array.from({ length: 7 }, (_, day) => `<td><button>${first + day}</button></td>`).join("")}</tr>`;

const PAGES: Record<string, string> = {
  "/two-parts": `<button onclick="state.textContent='Durum: yolda'; setTimeout(() => place.textContent='Konum: Ankara', 1500)">Sorgula</button><p id="state"></p><p id="place"></p>`,
  "/clock": `<button onclick="state.textContent='Kayıt alındı'">Kaydet</button><p id="state"></p><p id="clock"></p><script>setInterval(() => clock.textContent = "Saat " + Date.now(), 400)</script>`,
  "/products": `<div class="item"><h3>Defter</h3><span class="cost">12,50 TL</span></div><div class="item"><h3>Kalem</h3><span class="cost">5 TL</span></div>`,
  "/chips": `<style>.chip { cursor: pointer }</style><div><span class="chip active">Vegan</span> <span class="chip">Glutensiz</span></div><button aria-pressed="true">Kalın</button><input list="cities" placeholder="Şehir"><datalist id="cities"><option>İzmir</datalist>`,
  "/window": `<button>Kaydet</button><div role="dialog" aria-modal="true" style="position:fixed;top:80px;left:20px;background:#fff"><button onclick="state.textContent='pencere'">Kaydet</button></div><p id="state"></p>`,
  "/table": `<table><thead><tr><th>Ad<th>Yaş</thead><tbody><tr><td>Ali<td>30<tr><td>Veli<td>40</table><div>Showing 1 to 2 of 12 entries</div><a href="#">Next</a>`,
  "/tables": `<table><tr><td>Tarihçe<td>Coğrafya</table><table hidden><tr><th>Gizli<tr><td>x</table><table><tr><th>İl<th>Nüfus<tr><td>Adana<td>2<tr><td>Bursa<td>3<tr><td>Çorum<td>1</table>`,
  "/table-tr": `<table><thead><tr><th>Ad</thead><tbody><tr><td>Ali<tr><td>Veli</table><div>12 kayıttan 1 - 2 arasındaki kayıtlar gösteriliyor</div><button>Sonraki</button>`,
  "/calendar": `<b>Ocak 2027</b><table>${week(1)}${week(8)}</table><button>3</button><button>9</button><button>4</button><button>7</button><p>${Array.from({ length: 12 }, (_, day) => `<button ${day < 5 ? "disabled" : ""}>${day + 1} Mart 2027</button>`).join(" ")}</p>`,
  "/searching": `<label><input type="checkbox">A</label> <span id="state">Seferler aranıyor…</span><script>setTimeout(() => state.textContent = "Sefer 08:30", 1200)</script>`,
  "/late-list": `<div id="list"></div><button onclick="fetch('/slow').then(() => list.textContent = 'Geldi')">Getir</button>`,
  "/slow": "",
  "/stale-boxes": `<div id="rows"><label><input type="checkbox">Eski</label> <button onclick="state.textContent='eski'">Seç</button></div><button onclick="fetch('/slow').then(() => rows.innerHTML = '<label><input type=checkbox>Yeni</label> <button onclick=&quot;state.textContent=\\'yeni\\'&quot;>Seç</button>')">Sayfa 2</button><p id="state"></p>`,
  "/lost-tick": `<label><input type="checkbox" id="box">Kargo</label><script>let lost = 0; box.onclick = (event) => { if (lost++ === 0) event.preventDefault(); }</script>`,
  "/seats": `<p id="secilen"></p>${["D", "E"].map((row) => `<div style="display:flex;gap:4px"><div>${row}</div>${[1, 2, 3].map((seat) => (seat === 2 ? `<div>${seat}</div>` : `<div style="cursor:pointer" onclick="secilen.textContent='${row}${seat}'">${seat}</div>`)).join("")}<div>320 TL</div></div>`).join("")}<div style="display:flex;flex-direction:column"><div>Üst</div><div>Alt</div></div>`,
  "/far-frame": `<iframe name="kutu" style="width:600px;height:300px" srcdoc="<button onclick=&quot;this.textContent='Basıldı'&quot;>Mesafe</button><p draggable=true id=kart ondragstart=&quot;event.dataTransfer.setData('text','x')&quot;>Kart</p><div id=yer style=height:60px ondragover=&quot;event.preventDefault()&quot; ondrop=&quot;this.textContent='Bırakıldı'&quot;>Yer</div>"></iframe><div style="height:3000px"></div><button>Alt</button>`,
  "/numbers": `<table id="t"></table><p id="pager"></p><script>const show = (page) => { t.innerHTML = "<tr><th>Ad</tr>" + [1, 2].map((row) => "<tr><td>Kayıt " + page + "-" + row + "</tr>").join(""); pager.innerHTML = [1, 2, 3, 4].map((number) => "<button onclick='show(" + number + ")'>" + number + "</button>").join(""); }; show(1)</script>`,
  "/cake": `<div><div class="etiket">Kaç kişilik? <b id="kisi">10 kişilik</b></div><input type="range" min="6" max="40" step="2" value="10" oninput="kisi.textContent = value + ' kişilik'"></div><div><div>Pasta üzerine yazı</div><input id="yazi"></div><p>Renk: <b id="renk">Beyaz</b></p>${["beyaz", "lila", "pembe"].map((name) => `<div data-r="${name}" onclick="renk.textContent='${name}'" style="cursor:pointer;width:24px;height:24px"></div>`).join("")}<input placeholder="Tarih" readonly>`,
  "/question": `<button onclick="kutu.hidden=false">Yayınla</button><div id="kutu" hidden role="dialog" style="position:fixed;inset:30% 30%;background:#eee"><h2>Yayınlansın mı?</h2><button onclick="kutu.innerHTML='Yayınlandı'">Evet</button> <button>Vazgeç</button></div>`,
  "/late-rows": `<div id="rows"><p>Pahalı 1</p><p>Pahalı 2</p></div><button onclick="fetch('/slow').then(() => rows.innerHTML = '<p>Ucuz 1</p><p>Ucuz 2</p>')">Ucuzlar</button>`,
  "/notice": `<div style="height:200px"></div><button onclick="state.textContent='tamam'" style="position:fixed;bottom:5px">Sayfa 2</button><p id="state"></p><div id="notice" style="position:fixed;bottom:0;left:0;right:0;height:60px;background:#eee">Çerez kullanılır <button style="float:right" onclick="notice.remove()">Anladım</button></div>`,
  "/dates": `<table><tr><th>Tarih<th>Tutar<tr><td>04.09.2025<td>10 TL<tr><td>11.10.2024<td>20 TL<tr><td>30.01.2026<td>5 TL</table>`,
  "/long": `<p id="long">${"uzun metin ".repeat(400)}</p>`,
};

let server: Server;
let address: string;
let browser: Browser;
let session: Session;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-clear-"));
  server = createServer((request, response) => {
    if (request.url === "/slow") return void setTimeout(() => response.end("x"), 1_200);
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><title>t</title>${PAGES[request.url!] ?? ""}`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await Browser.launch(settingsSchema.parse({ data: { directory } }));
});
beforeEach(async () => { session = await browser.openSession(); });
afterEach(() => session?.close());
after(async () => {
  await browser?.close();
  server?.close();
  await rm(directory, { recursive: true, force: true });
});

const run = (path: string, steps: Step[], includeView?: boolean) => runTask(session, [{ goto: address + path }, ...steps], includeView);
const compute = async (code: string) => {
  const { status, data, reason } = await run("/products", [{ script: { name: "x", code } }]);
  return status === "done" ? JSON.parse(String(data!.x)) : reason;
};

test("adds what arrives after the answer to the same answer", async () => {
  const ask: Step = { submit: { on: { button: "Sorgula" }, result: "answer" } };
  assert.equal((await run("/two-parts", [ask])).data!.answer, "Durum: yolda\n(a little later) Konum: Ankara");
  const { data } = await run("/two-parts", [ask, { wait: { text: "Konum" } }, { read: { name: "place", selector: "#place" } }]);
  assert.deepEqual(data, { answer: "Durum: yolda\n(a little later) Konum: Ankara", place: "Konum: Ankara" });
});

test("does not take a running clock for a late answer", async () => {
  const { data } = await run("/clock", [{ submit: { on: { button: "Kaydet" }, result: "answer" } }]);
  assert.doesNotMatch(String(data!.answer), /a little later/);
});

test("says which column is empty and what a row really holds", async () => {
  const { data, notes } = await run("/products", [{ collect: { name: "items", rows: ".item", columns: { name: "h3", price: ".price" } } }]);
  assert.match(String(data!.items), /^2 rows/);
  assert.match(notes!.join(), /"price" \(\.price\) is empty in every row; a row holds h3 "Defter", span\.cost "12,50 TL"/);
});

test("suggests the repeating parts when the guessed rows do not exist", async () => {
  const { status, candidates } = await run("/products", [{ collect: { name: "items", rows: ".product", columns: { name: "h3" } } }]);
  assert.equal(status, "stopped");
  assert.equal(candidates![0], "div.item ×2");
});

test("says which other tables the page has, so that a wrong one is noticed", async () => {
  const collect = (table?: number): Step => ({ collect: { name: "cities", ...(table && { table }) } });
  const menu = await run("/tables", [collect()]);
  assert.match(String(menu.data!.cities), /this is table 1; the page also has table 2 "İl \| Nüfus" ×3/);
  const cities = await run("/tables", [collect(2)]);
  assert.match(String(cities.data!.cities), /^3 rows.*this is table 2; the page also has table 1 "Tarihçe \| Coğrafya" ×1/s);
  const only = await run("/table", [collect()]);
  assert.doesNotMatch(String(only.data!.cities), /also has/);
});

test("says when a table shows only a part of its rows", async () => {
  const { data } = await run("/table", [{ collect: { name: "people", table: 1 } }]);
  assert.match(String(data!.people), /only this page: it shows 1–2 of 12; add "next": \{"link":"Next"\}/);
  const turkish = await run("/table-tr", [{ collect: { name: "people", table: 1 } }]);
  assert.match(String(turkish.data!.people), /it shows 1–2 of 12; add "next": \{"button":"Sonraki"\}/);
});

test("runs harmless scripts and still refuses those that change the page", async () => {
  assert.deepEqual(await compute(`return [..."a1b2".matchAll(/[a-z](\\d)/g)].map((match) => match[1])`), ["1", "2"]);
  assert.deepEqual(await compute(`return Object.fromEntries([...document.querySelectorAll(".item")].map((item) => [item.children[0].innerText, item.children[1].innerText]))`), { Defter: "12,50 TL", Kalem: "5 TL" });
  assert.deepEqual(await compute(`const url = new URL("https://a.b:8/c?x=1&y=a+b#z"); return [url.host, url.pathname, url.searchParams.get("y"), new URL("/k", location.href).pathname]`), ["a.b:8", "/c", "a b", "/k"]);
  assert.match(await compute(`document.body.innerHTML = ""; return 1`), /can only read/);
  assert.match(await compute(`document.title = [..."a".matchAll(/a/g)].length; return 1`), /can only read/);
  assert.equal(await session.runScript(`return String(URL).includes("native code") && String("".matchAll).includes("native code") && document.title === "t"`), true);
});

test("shows what is chosen and which field offers suggestions", async () => {
  const { view } = await run("/chips", [], true);
  assert.match(view!, /\[button: Vegan \(selected\)\] \[button: Glutensiz\]/);
  assert.match(view!, /\[button: Kalın \(pressed\)\]/);
  assert.match(view!, /\[field: Şehir \(suggestions\)\]/);
});

test("prefers the button of the open window", async () => {
  const { data } = await run("/window", [{ click: { button: "Kaydet" } }, { read: { name: "state", selector: "#state" } }]);
  assert.equal(data!.state, "pencere");
});

test("shortens the days of a calendar but not unordered numbers", async () => {
  const { view, status } = await run("/calendar", [{ click: { button: "12" } }], true);
  assert.equal(status, "done");
  assert.match(view!, /\[buttons: 1–7\]\n\[buttons: 8–14\]\n\[button: 3\]/);
  assert.match(view!, /\[buttons: 1 Mart 2027–5 Mart 2027 \(disabled\)\] \[buttons: 6 Mart 2027–12 Mart 2027\]/);
});

test("reads a known name together with what stands beside it", async () => {
  assert.equal((await run("/products", [{ read: { name: "item", text: "Defter" } }])).data!.item, "Defter 12,50 TL");
});

test("waits for loading and answers before it shows the page", async () => {
  assert.match((await run("/searching", [], true)).view!, /Sefer 08:30/);
  assert.match((await run("/late-list", [{ click: { button: "Getir" } }], true)).view!, /Geldi/);
});

test("reads, computes and collects only after the answer to the last click", async () => {
  const click: Step = { click: { button: "Getir" } };
  assert.equal((await run("/late-list", [click, { read: { name: "list", selector: "#list" } }])).data!.list, "Geldi");
  assert.equal((await run("/late-list", [click, { script: { name: "list", code: "return document.querySelector('#list').innerText" } }])).data!.list, "Geldi");
  assert.match(String((await run("/late-rows", [{ click: { button: "Ucuzlar" } }, { collect: { name: "rows", rows: "#rows p", columns: { name: "" } } }])).data!.rows), /Ucuz 1/);
});

test("checks what must be there and what must be gone only after the answer", async () => {
  const click: Step = { click: { button: "Getir" } };
  assert.equal((await run("/late-list", [click, { expect: { text: "Geldi" } }])).status, "done");
  assert.match((await run("/late-list", [click, { expect: { absent: "Geldi" } }])).reason!, /should not be on the page/);
});

test("never acts on rows that are about to be replaced", async () => {
  const click: Step = { click: { button: "Sayfa 2" } };
  assert.match((await run("/stale-boxes", [click, { tick: { field: "Eski" } }])).reason!, /not found/);
  assert.equal((await run("/stale-boxes", [click, { tick: { field: "Yeni" } }])).status, "done");
  assert.equal((await run("/stale-boxes", [click, { click: { button: "Seç", nth: 1 } }, { read: { name: "state", selector: "#state" } }])).data!.state, "yeni");
});

test("ticks a box again when the first click was lost", async () => {
  const { data, reason } = await run("/lost-tick", [{ tick: { field: "Kargo" } }, { script: { name: "ticked", code: "return document.querySelectorAll('input:checked').length" } }]);
  assert.equal(String(data?.ticked), "1", reason);
});

test("says how to close what covers an element and does not repeat it in vain", async () => {
  const click: Step = { click: { button: "Sayfa 2" } };
  const { reason } = await run("/notice", [click]);
  assert.match(reason!, /is covered by another element; if that is a notice, put this before the step: (\{.*\})$/);
  const closing = JSON.parse(/before the step: (.*)$/.exec(reason!)![1]) as Step;
  const { data } = await run("/notice", [closing, click, { read: { name: "state", selector: "#state" } }]);
  assert.equal(data!.state, "tamam");
  const repeated = await runTask(session, [{ repeat: { times: 6, steps: [{ goto: `${address}/notice` }, click] } }]);
  assert.match(repeated.reason!, /2 of 6 attempts failed; stopped after attempt 2 because the same element is covered every time/);
});

test("clicks and drags inside a frame that was scrolled out of sight", async () => {
  const { status, reason } = await run("/far-frame", [{ click: { button: "Alt" } }, { frame: "kutu" }, { click: { button: "Mesafe" } }, { wait: { text: "Basıldı" } }, { drag: { from: { element: "Kart" }, to: { element: "Yer" } } }, { wait: { text: "Bırakıldı" } }]);
  assert.equal(status, "done", reason);
});

test("follows numbered pages to the last one", async () => {
  const startedAt = Date.now();
  const { data } = await run("/numbers", [{ collect: { name: "numbers", table: 1, next: { button: "2" } } }]);
  assert.match(String(data!.numbers), /^8 rows from 4 pages/);
  assert.ok(Date.now() - startedAt < 9_000, String(Date.now() - startedAt));
});

test("names fields after the text above them and shows colour choices", async () => {
  const { view, data, status, reason } = await run("/cake", [{ type: { field: "Kaç kişilik?", text: "24" } }, { type: { field: "Pasta üzerine yazı", text: "İyi ki doğdun" } }, { click: { button: "lila (selected)" } }, { read: { name: "renk", selector: "#renk" } }], true);
  assert.equal(status, "done", reason);
  assert.equal(data!.renk, "lila");
  assert.match(view!, /\[button: beyaz\] ?\n?\[button: lila\]/);
  assert.match(view!, /field: Kaç kişilik\? = "24"/);
  const startedAt = Date.now();
  assert.match((await run("/cake", [{ type: { field: "Tarih", text: "1" } }])).reason!, /is read-only; click it/);
  assert.ok(Date.now() - startedAt < 4_500, String(Date.now() - startedAt));
});

test("shows what stands in one row in one line and finds equal names by their row", async () => {
  const { view, data } = await run("/seats", [{ click: { button: "3", near: "E" } }, { read: { name: "seat", selector: "#secilen" } }], true);
  assert.equal(data!.seat, "E3");
  assert.match(view!, /^D \[button: 1\] 2 \[button: 3\] 320 TL$/m);
  assert.match(view!, /^Üst\nAlt$/m);
});

test("says that a question of the page still waits for an answer", async () => {
  const { notes } = await run("/question", [{ submit: { on: { button: "Yayınla" }, result: "r" } }]);
  assert.match(String(notes), /nothing is done until you click the answer/);
});

test("sorts and compares dates as dates and never adds them up", async () => {
  const collect = (extra: object): Step => ({ collect: { name: "dates", table: 1, ...extra } });
  const sorted = String((await run("/dates", [collect({ sort: "-Tarih" })])).data!.dates);
  assert.match(sorted, /30\.01\.2026.*04\.09\.2025.*11\.10\.2024/s);
  assert.match(sorted, /totals: Tutar 35 TL/);
  assert.match(String((await run("/dates", [collect({ where: { Tarih: ">=04.09.2025" } })])).data!.dates), /^2 of 3 rows/);
});

test("stops when every column is empty and reads the row itself by its own selector", async () => {
  const collect = (columns: Record<string, string>): Step => ({ collect: { name: "items", rows: ".item", columns } });
  const { status, candidates } = await run("/products", [collect({ name: ".title" })]);
  assert.equal(status, "stopped");
  assert.match(candidates![0], /span\.cost/);
  assert.match(String((await run("/products", [collect({ all: ".item" })])).data!.items), /Defter 12,50 TL/);
});

test("says how much of a long text was cut", async () => {
  assert.match(String((await run("/long", [{ read: { name: "text", selector: "#long" } }])).data!.text), /… \(cut: 3000 of 4399 characters; read more with `maxLength`\)$/);
});
