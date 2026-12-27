import { ICON_ADDRESS } from "../shared/icon.js";
import type { RunTab } from "./run-tab.js";
import type { BrowserOptions } from "../browser/browser-choice.js";
import { THEME } from "./theme.js";
import type { Language } from "./step-label.js";

const TEXT = {
  tr: { idle: "Tekmil hazır. İş başlayınca adımları ve tarayıcıyı burada göreceksin.", lost: "Tekmil bağlantısı koptu. Sayfayı yeniden açtır.", browser: "Tarayıcı", profile: "Profil", chooseProfile: "Profil seç…", byDefault: "Varsayılan", custom: "Ayar dosyasındaki", nextRun: "Sonraki işte geçerli", show: "Tarayıcıda göster", shownNow: "Tarayıcıda açık", pictures: "Fotoğraflı kanıt", jobs: "İşler", states: { running: "Çalışıyor", paused: "Durduruldu", asking: "Seni bekliyor", finished: "Bitti", done: "Tamamlandı", stopped: "Tamamlanmadı", handover: "Yapay zekâya devredildi", input: "Yapay zekâya soruldu" } as Record<string, string> },
  en: { idle: "Tekmil is ready. The steps and the browser appear here when a run starts.", lost: "The connection to Tekmil was lost. Have the page opened again.", browser: "Browser", profile: "Profile", chooseProfile: "Choose a profile…", byDefault: "Default", custom: "From the settings file", nextRun: "Applies to the next run", show: "Show in browser", shownNow: "Open in the browser", pictures: "Photo proof", jobs: "Jobs", states: { running: "Running", paused: "Stopped", asking: "Waiting for you", finished: "Finished", done: "Done", stopped: "Not completed", handover: "Handed back to the AI", input: "The AI was asked" } as Record<string, string> },
};

const STYLES = `
  html, body { height: 100%; }
  body { display: flex; flex-direction: column; background: var(--page); }
  iframe { flex: 1; width: 100%; border: 0; }
  header { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 10px 12px 6px; font-size: 13px; }
  h1 { display: flex; align-items: center; gap: 8px; margin: 0 auto 0 0; font-size: 16px; }
  label, #note { color: var(--muted); }
  #pictures[aria-pressed="true"] { border-color: var(--done); color: var(--done); }
  select, button { max-width: 100%; padding: 4px 8px; }
  nav { display: flex; flex: none; gap: 2px; padding: 4px 8px 0; border-bottom: 1px solid var(--line); overflow: auto hidden; scrollbar-width: thin; }
  nav button { display: flex; flex: 0 0 auto; align-items: center; gap: 8px; max-width: 200px; border-color: transparent; border-radius: 8px 8px 0 0; background: none; color: var(--muted); font-size: 13px; }
  nav button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  nav button[aria-selected="true"] { border-color: var(--line); border-bottom-color: var(--surface); background: var(--surface); color: var(--text); font-weight: 600; }
  nav button:focus-visible { outline-offset: -2px; }
  nav button::before { content: ""; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--waiting); }
  nav .done::before { background: var(--done); }
  nav .stopped::before { background: var(--failed); }
  nav .running::before { border: 2px solid var(--done); background: none; animation: pulse 1s ease-in-out infinite alternate; }
  @keyframes pulse { to { opacity: .25; } }
  @media (prefers-reduced-motion: reduce) { nav button::before { animation: none !important; } }
  p { margin: auto; padding: 24px; max-width: 40ch; color: var(--muted); font-size: 15px; text-align: center; }
`;

type WatchText = (typeof TEXT)[Language];
type RunDescription = { id?: number; steps?: object[]; result?: object; canShow?: boolean; pictures?: boolean; isPast?: boolean; tabs?: RunTab[] };

function runWatchPage(text: WatchText): void {
  const POLL_MS = 250;
  const frame = document.querySelector("iframe")!;
  const menu = document.querySelector("select")!;
  const show = document.getElementById("show")!;
  const pictures = document.getElementById("pictures")!;
  const note = document.getElementById("note")!;
  const tabList = document.querySelector("nav")!;
  const tabs = new Map<number, HTMLButtonElement>();
  const notice = document.querySelector("p")!;
  let shown: RunDescription = {};
  let chosen: number | undefined;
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

  function renderMenu({ selected, defaultTitle, browsers, profiles }: BrowserOptions): void {
    document.querySelector("label")!.textContent = profiles ? text.profile : text.browser;
    if (profiles) {
      const placeholder = new Option(text.chooseProfile, "");
      placeholder.disabled = true;
      menu.replaceChildren(placeholder, ...profiles.map(({ name, title }) => new Option(title, name)));
      menu.value = selected;
      return;
    }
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

  async function showInBrowser(): Promise<void> {
    await fetch(`show?run=${shown.id}`, { method: "POST" });
    note.textContent = text.shownNow;
  }

  async function togglePictures(): Promise<void> {
    const isWanted = pictures.getAttribute("aria-pressed") !== "true";
    await fetch("pictures", { method: "POST", body: JSON.stringify(isWanted) });
    pictures.setAttribute("aria-pressed", String(isWanted));
  }

  function chooseTab(id: number): void {
    chosen = id === [...tabs.keys()].at(-1) ? undefined : id;
    void refresh().catch(() => showNotice(text.lost));
  }

  function addTab(id: number): HTMLButtonElement {
    const tab = document.createElement("button");
    tab.role = "tab";
    tab.append(document.createElement("span"));
    tab.addEventListener("click", () => chooseTab(id));
    tabs.set(id, tab);
    tabList.append(tab);
    return tab;
  }

  function renderTabs(described: RunTab[], selected?: number): void {
    const known = new Set(described.map(({ id }) => id));
    tabs.forEach((tab, id) => {
      if (known.has(id)) return;
      tab.remove();
      tabs.delete(id);
    });
    tabList.hidden = described.length < 2;
    described.forEach(({ id, title, state }) => {
      const tab = tabs.get(id) ?? addTab(id);
      const label = `${id} · ${title}`;
      if (tab.className !== state) tab.className = state;
      if (tab.textContent !== label) tab.firstElementChild!.textContent = label;
      tab.title = `${label} · ${text.states[state] ?? state}`;
      tab.setAttribute("aria-label", tab.title);
      const isSelected = id === selected;
      if (isSelected && tab.ariaSelected !== "true") tab.scrollIntoView({ block: "nearest", inline: "nearest" });
      tab.ariaSelected = String(isSelected);
      tab.tabIndex = isSelected ? 0 : -1;
    });
  }

  function moveBetweenTabs(event: KeyboardEvent): void {
    const offset = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const ids = [...tabs.keys()];
    const next = offset && ids[ids.indexOf(shown.id!) + offset];
    if (!next) return;
    event.preventDefault();
    tabs.get(next)!.focus();
    chooseTab(next);
  }

  function deliverResult(): void {
    if (!isFrameReady || isResultSent || !shown.result) return;
    isResultSent = true;
    send({ method: "ui/notifications/tool-result", params: shown.result });
  }

  async function answer({ id, method, params }: { id: string; method: string; params: any }): Promise<void> {
    if (method === "ui/initialize") {
      send({ id, result: { hostCapabilities: { serverTools: {} }, hostContext: { displayMode: shown.isPast ? "inline" : "fullscreen", followsRuns: !shown.isPast, isPast: shown.isPast } } });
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
    const wanted = chosen;
    const run: RunDescription = await (await fetch(`run?run=${wanted ?? ""}`)).json();
    if (wanted !== chosen) return;
    pictures.hidden = run.pictures === undefined;
    pictures.setAttribute("aria-pressed", String(run.pictures === true));
    renderTabs(run.tabs ?? [], run.id);
    if (run.id === undefined) return showNotice(text.idle);
    const isNew = run.id !== shown.id;
    shown = run;
    show.hidden = !run.canShow || Boolean(run.isPast);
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
  tabList.addEventListener("keydown", moveBetweenTabs);
  show.addEventListener("click", () => void showInBrowser().catch(() => showNotice(text.lost)));
  pictures.addEventListener("click", () => void togglePictures().catch(() => showNotice(text.lost)));
  loadMenu().catch(() => {});
  follow();
}

export function renderWatchPage(language: Language): string {
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><title>Tekmil</title><link rel="icon" href="${ICON_ADDRESS}"><meta name="viewport" content="width=device-width"><style>${THEME}${STYLES}</style></head>`
    + `<body><header><h1><img src="${ICON_ADDRESS}" alt="" width="20" height="20">Tekmil</h1><span id="note" role="status"></span><button id="pictures" aria-pressed="false" hidden>${TEXT[language].pictures}</button><button id="show" hidden>${TEXT[language].show}</button><label for="browsers">${TEXT[language].browser}</label><select id="browsers"></select></header><nav role="tablist" aria-label="${TEXT[language].jobs}" hidden></nav><p></p><iframe title="Tekmil" hidden></iframe><script>(${runWatchPage})(${JSON.stringify(TEXT[language])})</script></body></html>`;
}
