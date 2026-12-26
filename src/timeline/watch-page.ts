import type { BrowserOptions } from "../browser/browser-choice.js";
import { THEME } from "./theme.js";
import type { Language } from "./step-label.js";

const TEXT = {
  tr: { idle: "Tekmil hazır. İş başlayınca adımları ve tarayıcıyı burada göreceksin.", lost: "Tekmil bağlantısı koptu. Sayfayı yeniden açtır.", browser: "Tarayıcı", byDefault: "Varsayılan", custom: "Ayar dosyasındaki", nextRun: "Sonraki işte geçerli" },
  en: { idle: "Tekmil is ready. The steps and the browser appear here when a run starts.", lost: "The connection to Tekmil was lost. Have the page opened again.", browser: "Browser", byDefault: "Default", custom: "From the settings file", nextRun: "Applies to the next run" },
};

const STYLES = `
  html, body { height: 100%; }
  body { display: flex; flex-direction: column; background: var(--page); }
  iframe { flex: 1; width: 100%; border: 0; }
  header { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 10px 12px 6px; font-size: 13px; }
  h1 { margin: 0 auto 0 0; font-size: 16px; }
  label, #note { color: var(--muted); }
  select { max-width: 100%; padding: 4px 8px; }
  p { margin: auto; padding: 24px; max-width: 40ch; color: var(--muted); font-size: 15px; text-align: center; }
`;

type WatchText = (typeof TEXT)[Language];
type RunDescription = { id?: number; steps?: object[]; result?: object };

function runWatchPage(text: WatchText): void {
  const POLL_MS = 250;
  const frame = document.querySelector("iframe")!;
  const menu = document.querySelector("select")!;
  const note = document.getElementById("note")!;
  const notice = document.querySelector("p")!;
  let shown: RunDescription = {};
  let isFrameReady = false;
  let isResultSent = false;

  const send = (message: object) => frame.contentWindow!.postMessage({ jsonrpc: "2.0", ...message }, location.origin);

  function showNotice(message: string): void {
    notice.textContent = message;
    notice.hidden = message === "";
    frame.hidden = message !== "";
  }

  async function callTool(params: object): Promise<object> {
    const response = await fetch("call", { method: "POST", body: JSON.stringify(params) });
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  }

  function renderMenu({ selected, defaultTitle, browsers }: BrowserOptions): void {
    const byDefault = defaultTitle ? `${text.byDefault} (${defaultTitle})` : text.byDefault;
    const options = [
      new Option(byDefault, "default"),
      ...browsers.map(({ name, title }) => new Option(title, name)),
      ...(selected === "custom" ? [new Option(text.custom, "custom")] : []),
    ];
    menu.replaceChildren(...options);
    menu.value = selected;
  }

  async function loadMenu(init?: RequestInit): Promise<void> {
    renderMenu(await (await fetch("browser", init)).json());
  }

  async function chooseBrowser(): Promise<void> {
    if (menu.value === "custom") return;
    await loadMenu({ method: "POST", body: JSON.stringify(menu.value) });
    note.textContent = text.nextRun;
  }

  function deliverResult(): void {
    if (!isFrameReady || isResultSent || !shown.result) return;
    isResultSent = true;
    send({ method: "ui/notifications/tool-result", params: shown.result });
  }

  async function answer({ id, method, params }: { id: string; method: string; params: any }): Promise<void> {
    if (method === "ui/initialize") {
      send({ id, result: { hostCapabilities: { serverTools: {} }, hostContext: { displayMode: "fullscreen" } } });
    } else if (method === "ui/notifications/initialized") {
      isFrameReady = true;
      send({ method: "ui/notifications/tool-input", params: { arguments: { steps: shown.steps } } });
      deliverResult();
    } else if (method === "ui/request-display-mode") {
      send({ id, result: { mode: "fullscreen" } });
    } else if (method === "tools/call") {
      await callTool(params).then((result) => send({ id, result }), (error) => send({ id, error: { code: -32000, message: String(error) } }));
    }
  }

  async function refresh(): Promise<void> {
    const run: RunDescription = await (await fetch("run")).json();
    if (run.id === undefined) return showNotice(text.idle);
    const isNew = run.id !== shown.id;
    shown = run;
    showNotice("");
    if (isNew) {
      note.textContent = "";
      isFrameReady = false;
      isResultSent = false;
      frame.src = `timeline?run=${run.id}`;
    }
    deliverResult();
  }

  async function follow(): Promise<void> {
    for (;;) {
      await refresh().catch(() => showNotice(text.lost));
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  }

  addEventListener("message", ({ source, data }) => {
    if (source === frame.contentWindow && data?.method) answer(data);
  });
  menu.addEventListener("change", () => void chooseBrowser().catch(() => showNotice(text.lost)));
  loadMenu().catch(() => {});
  follow();
}

export function renderWatchPage(language: Language): string {
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><title>Tekmil</title><meta name="viewport" content="width=device-width"><style>${THEME}${STYLES}</style></head>`
    + `<body><header><h1>Tekmil</h1><span id="note" role="status"></span><label for="browsers">${TEXT[language].browser}</label><select id="browsers"></select></header><p></p><iframe title="Tekmil" hidden></iframe><script>(${runWatchPage})(${JSON.stringify(TEXT[language])})</script></body></html>`;
}
