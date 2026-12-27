import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Step } from "../../src/tasks/steps.js";

export type BrokenCase = { name: string; steps: Step[]; step: number; cause: RegExp; location?: RegExp };

const BUNDLE = "function pay(){null.total}document.querySelector('button').onclick=()=>pay();\n//# sourceMappingURL=bundle.js.map";
const BUNDLE_MAP = JSON.stringify({ version: 3, file: "bundle.js", sources: ["webpack://shop/./src/pay.ts"], names: [], mappings: "AAWE" });
const FAKE_KEY = "gizli-deger-123456";

const button = (script: string) => `<button>Dene</button><p id="state"></p><script>
  const state = document.getElementById("state");
  document.querySelector("button").onclick = async () => { state.textContent = "denendi"; ${script} };
</script>`;

const createPages = (otherOrigin: string): Record<string, string> => ({
  "/type-error": button("undefined.price"),
  "/rejection": button(`setTimeout(() => Promise.reject(new Error("Stok servisi yanıt vermedi")), 50)`),
  "/server-error": button(`fetch("/api/order?token=${FAKE_KEY}", { method: "POST" })`),
  "/offline": button(`fetch("http://127.0.0.1:9/api").catch(() => {})`),
  "/cors": button(`fetch("${otherOrigin}/api/order").catch(() => {})`),
  "/console": button(`console.error("Ödeme başarısız: %s", "kart reddedildi", { password: "${FAKE_KEY}", code: 51 })`),
  "/bundle": `<button>Dene</button><script src="/bundle.js"></script>`,
  "/worker": button(`new Worker("/worker.js")`),
  "/missing-script": `<h1>Mağaza</h1><script src="/app.js"></script><button>Dene</button>`,
  "/late": button(`setTimeout(() => fetch("/slow-api"), 30)`),
  "/route-change": button(`setTimeout(() => { history.pushState({}, "", "/yeni"); document.body.insertAdjacentHTML("beforeend", "<h2>Yeni sayfa</h2>"); }, 100); throw new Error("Geçişten önce bozuldu")`),
  "/healthy": button(`fetch("/ok"); console.log("tamam"); console.warn("önemsiz")`),
  "/fixable": button(`fetch("/fixable-api")`),
});

export async function startBrokenSite() {
  let isFixed = false;
  let flakyVisits = 0;
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url!, "http://broken");
    const send = (status: number, type: string, body: string, target: ServerResponse = response) => target.writeHead(status, { "content-type": type }).end(body);
    const page = createPages(`http://localhost:${port}`)[pathname];
    if (page) return void send(200, "text/html; charset=utf-8", `<!doctype html><meta charset="utf-8"><title>Bozuk</title>${page}`);
    switch (pathname) {
      case "/bundle.js": return void send(200, "text/javascript", BUNDLE);
      case "/bundle.js.map": return void send(200, "application/json", BUNDLE_MAP);
      case "/worker.js": return void send(200, "text/javascript", `throw new Error("Hesaplama çöktü")`);
      case "/api/order": return void send(500, "application/json", JSON.stringify({ message: "stok kolonu yok", token: FAKE_KEY }));
      case "/slow-api": return void setTimeout(() => send(503, "text/plain", "bakım"), 500);
      case "/fixable-api": return void send(isFixed ? 200 : 500, "text/plain", isFixed ? "ok" : "bozuk");
      case "/flaky": return void send(200, "text/html; charset=utf-8", flakyVisits++ ? "<p>ikinci</p>" : "<p>birinci</p>");
      case "/ok": return void send(200, "text/plain", "ok");
      default: send(404, "text/plain", "yok");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;
  const press = (path: string, ...rest: Step[]): Step[] => [{ goto: url + path }, { click: { button: "Dene" } }, ...rest];
  const waitForState: Step = { wait: { text: "denendi" } };
  const cases: BrokenCase[] = [
    { name: "type error in a click handler", steps: press("/type-error", waitForState), step: 2, cause: /TypeError.*price/, location: /type-error:\d+/ },
    { name: "unhandled rejection", steps: press("/rejection", waitForState, { wait: { text: "denendi" } }), step: 2, cause: /Stok servisi yanıt vermedi/ },
    { name: "server error", steps: press("/server-error"), step: 2, cause: /POST \/api\/order returned 500/ },
    { name: "unreachable service", steps: press("/offline"), step: 2, cause: /127\.0\.0\.1:9\/api failed/ },
    { name: "blocked by CORS", steps: press("/cors"), step: 2, cause: /api\/order was blocked by CORS/ },
    { name: "console error", steps: press("/console"), step: 2, cause: /Ödeme başarısız: kart reddedildi/ },
    { name: "bundled code", steps: press("/bundle"), step: 2, cause: /TypeError.*total/, location: /\(src\/pay\.ts:12\)/ },
    { name: "worker crash", steps: press("/worker", waitForState), step: 2, cause: /Hesaplama çöktü/ },
    { name: "missing script", steps: press("/missing-script"), step: 1, cause: /GET \/app\.js returned 404/ },
    { name: "late failure", steps: press("/late"), step: 2, cause: /GET \/slow-api returned 503/ },
    { name: "error before a route change", steps: press("/route-change", { wait: { text: "Yeni sayfa" } }), step: 2, cause: /Geçişten önce bozuldu/ },
  ];
  return {
    url,
    cases,
    secret: FAKE_KEY,
    press,
    fix: () => { isFixed = true; },
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
