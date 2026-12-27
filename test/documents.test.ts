import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import { Browser } from "../src/browser/browser.js";
import type { Session } from "../src/browser/session.js";
import { settingsSchema } from "../src/config/settings.js";
import { readSpreadsheet } from "../src/documents/spreadsheet.js";
import { runTask } from "../src/tasks/task-runner.js";

const PAGES: Record<string, string> = {
  "/report": `<title>Rapor</title><h1>Yıllık rapor</h1><p>Giriş bölümü ığüşöç ve İstanbul.</p><p style="break-before:page">Örneklem 240 öğrenciden oluşur; ölçüm iki kez yapıldı.</p><p>Sonuç başka bir konudur.</p>`,
  "/": `<a href="/a">A</a><a href="/missing">Yok</a><a href="/logout">Çıkış</a><a href="mailto:x@y.z">Posta</a><a href="#top">Üst</a><script>"<a href='/fake'>"</script>`,
  "/a": `<!-- <a href="/hidden">x</a> --><a href='/b?x=1&amp;y=2'>B</a><a href="/">Geri</a>`,
  "/b": `<a href="/gone">Silinmiş</a>`,
  "/logout": "çıkıldı",
};

let server: Server;
let address: string;
let browser: Browser;
let session: Session;
let directory: string;
const visits: { path: string; cookie?: string }[] = [];

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "tekmil-documents-"));
  server = createServer(({ url, headers }, response) => {
    const path = new URL(url!, "http://localhost").pathname;
    visits.push({ path, cookie: headers.cookie });
    if (path === "/away") return response.writeHead(302, { location: address.replace("127.0.0.1", "localhost") }).end();
    response.writeHead(path in PAGES ? 200 : 404, { "content-type": "text/html; charset=utf-8", ...(path === "/" && { "set-cookie": "who=me" }) }).end(PAGES[path] ?? "yok");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await Browser.launch(settingsSchema.parse({ files: { uploadDirectory: directory, downloadDirectory: join(directory, "yok") }, network: { allowedHosts: ["127.0.0.1"] } }));
  session = await browser.openSession();
});
after(async () => {
  await browser?.close();
  server?.close();
  await rm(directory, { recursive: true, force: true });
});

function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const entries: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc32(text), 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), data);
    entries.push(entry, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length / 2, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...entries, end]);
}

test("reads only the wanted part of a PDF", async () => {
  await runTask(session, [{ goto: `${address}/report` }]);
  await writeFile(join(directory, "rapor.pdf"), await session.printPdf());
  const { data, reason } = await runTask(session, [
    { document: { name: "bulunan", file: "rapor.pdf", find: "ÖRNEKLEM 240" } },
    { document: { name: "ilk", file: "rapor.pdf", pages: "1" } },
  ]);
  assert.deepEqual(data?.bulunan, ["2 pages", "p. 2: Örneklem 240 öğrenciden oluşur; ölçüm iki kez yapıldı."], reason);
  assert.match(String(data!.ilk), /Yıllık rapor Giriş bölümü ığüşöç ve İstanbul\./);
  const missing = await runTask(session, [{ document: { name: "x", file: "rapor.pdf", find: "uzay" } }, { document: { name: "y", file: "yok.pdf" } }]);
  assert.deepEqual([missing.progress, missing.data!.x, missing.view], ["1/2", ["2 pages", '"uzay" was not found in the document'], undefined]);
  assert.match((await runTask(session, [{ document: { name: "x", file: "rapor.pdf", pages: "9" } }])).reason!, /only 2 pages/);
  assert.match((await runTask(session, [{ document: { name: "x", url: `${address}/a` } }])).reason!, /not a PDF/);
});

test("reads spreadsheets with shared texts, dates and gaps", () => {
  const workbook = zip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Liste" sheetId="1" r:id="rId7"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Target="worksheets/sheet3.xml" Id="rId7"/></Relationships>',
    "xl/sharedStrings.xml": "<sst><si><t>Ad</t></si><si><r><t>Ay</t></r><r><t>şe &amp; Can</t></r></si><si><t>Tarih</t></si></sst>",
    "xl/styles.xml": '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>',
    "xl/worksheets/sheet3.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Tutar</t></is></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="C2" s="1"><v>46022</v></c></row><row r="3"/><row r="4"><c r="A4" t="str"><v>Ece</v></c><c r="B4"><v>1250.5</v></c></row></sheetData></worksheet>',
  });
  assert.deepEqual(readSpreadsheet(workbook), [{ Ad: "Ayşe & Can", Tutar: "", Tarih: "2025-12-31" }, { Ad: "Ece", Tutar: "1250.5", Tarih: "" }]);
  assert.throws(() => readSpreadsheet(Buffer.from("düz metin, tablo değil")), /not an \.xlsx/);
});

test("finds broken links over the whole site without the user's cookies", async () => {
  await runTask(session, [{ goto: `${address}/` }]);
  visits.length = 0;
  const { status, data } = await runTask(session, [{ links: {} }]);
  assert.equal(status, "stopped");
  assert.deepEqual(data!.links, ["6 links checked on 4 pages, 2 broken", `404: ${address}/missing (on ${address}/)`, `404: ${address}/gone (on ${address}/b?x=1&y=2)`]);
  assert.ok(visits.every(({ cookie }) => cookie === undefined));
});

test("does not leave the allowed sites through a redirect", async () => {
  visits.length = 0;
  assert.match((await runTask(session, [{ request: { url: `${address}/away` } }])).reason!, /only allow these sites/);
  assert.deepEqual(visits.map(({ path }) => path), ["/away"]);
});
