const PROTOCOL = "1.3";
const KEEP_ALIVE_MS = 20_000;
const BADGE_COLOR = "#1f8a63";
const PROBLEM_COLOR = "#b3261e";
const MENU = { track: ["Bunu takip et", "Track this"], collect: ["Tabloyu Excel'e çıkar", "Export the table to Excel"] };

const connections = new Set();
const suggested = new Set();
const HOST_NAME = "io.github.alpayklncrsln.tekmil";
let hub = "127.0.0.1:47653";
let starting;

const nameOf = (tabId) => `tab-${tabId}`;
const ownerOf = (tabId) => [...connections].find(({ tabs }) => tabs.has(tabId));

function showBadge(text, isProblem = false) {
  for (const tabId of suggested) chrome.action.setBadgeText({ text: null, tabId }).catch(() => {});
  suggested.clear();
  chrome.action.setBadgeBackgroundColor({ color: isProblem ? PROBLEM_COLOR : BADGE_COLOR });
  chrome.action.setBadgeText({ text });
}

function startTekmil() {
  starting ??= new Promise((resolve) => {
    const port = chrome.runtime.connectNative(HOST_NAME);
    port.onMessage.addListener(() => resolve(true));
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      starting = undefined;
      resolve(false);
    });
  });
  return starting;
}

async function ask(path, input = null) {
  const response = await fetch(`http://${hub}/${path}`, { method: "POST", body: JSON.stringify(input) });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.problem);
  return answer;
}

async function suggest(tabId) {
  if (connections.size) return;
  const { url } = await chrome.tabs.get(tabId);
  if (!/^https?:/.test(url ?? "") || await chrome.action.getBadgeText({})) return;
  const count = (await ask("sites"))[new URL(url).host];
  await chrome.action.setBadgeText({ text: count ? String(count) : null, tabId });
  if (count) suggested.add(tabId);
  else suggested.delete(tabId);
}

function readSelection() {
  const { rangeCount, anchorNode } = getSelection();
  if (!rangeCount) return {};
  const container = getSelection().getRangeAt(0).commonAncestorContainer;
  const element = container.nodeType === Node.ELEMENT_NODE ? container : container.parentElement;
  const isVisible = (item) => item.checkVisibility({ visibilityProperty: true }) && !item.closest("[aria-hidden=true]");
  const table = element.closest("table") ?? anchorNode.parentElement?.closest("table");
  const parts = [];
  for (let item = element; item; item = item.parentElement) {
    if (item.id && document.querySelectorAll(`#${CSS.escape(item.id)}`).length === 1) {
      parts.unshift(`#${CSS.escape(item.id)}`);
      break;
    }
    const alike = [...(item.parentElement?.children ?? [])].filter(({ localName }) => localName === item.localName);
    parts.unshift(alike.length > 1 ? `${CSS.escape(item.localName)}:nth-of-type(${alike.indexOf(item) + 1})` : CSS.escape(item.localName));
  }
  return { url: location.href, title: document.title || location.host, selector: parts.join(" > "), table: [...document.querySelectorAll("table")].filter(isVisible).indexOf(table) + 1 };
}

async function pick(kind, tabId) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: readSelection }).catch(() => { throw new Error("page"); });
    if (!result.selector) throw new Error("page");
    if (kind === "collect" && !result.table) throw new Error("table");
    const { title, url, selector, table } = result;
    if (!await ask("sites").catch(() => undefined)) await startTekmil();
    const { ticket } = await ask("order", kind === "collect" ? { kind, title, table } : { kind, title, url, selector });
    if (!await open(`${hub}/${ticket}`, kind === "collect" ? { offeredTab: tabId, keepsTabs: true } : {})) throw new Error("link");
  } catch ({ message }) {
    showBadge("✕", true);
    await ask("failure", { kind, reason: message }).catch(() => {});
  }
  await chrome.action.openPopup?.().catch(() => {});
}

class Connection {
  tabs = new Map();
  children = new Map();

  constructor(socket, { offeredTab, keepsTabs = false } = {}) {
    this.socket = socket;
    this.offeredTab = offeredTab;
    this.keepsTabs = keepsTabs;
    this.keepAlive = setInterval(() => this.emit("Tekmil.alive", {}), KEEP_ALIVE_MS);
    socket.addEventListener("message", ({ data }) => this.answer(JSON.parse(data)));
    socket.addEventListener("close", () => {
      if (!keepsTabs) chrome.tabs.remove([...this.tabs.keys()]).catch(() => {});
      this.end();
    });
  }

  send(message) {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  emit(method, params, sessionId) {
    this.send({ method, params, sessionId });
  }

  async answer({ id, method, params, sessionId }) {
    try {
      const result = await (sessionId && !method.startsWith("Browser.") ? this.sendToTab(sessionId, method, params) : this.manage(method, params));
      this.send({ id, result: result ?? {} });
    } catch (error) {
      this.send({ id, error: { message: readError(error) } });
    }
  }

  manage(method, params) {
    const actions = {
      "Browser.getVersion": () => ({ userAgent: navigator.userAgent, product: navigator.userAgent.match(/Chrome\/\S+/)?.[0] ?? "" }),
      "Target.setDiscoverTargets": () => ({}),
      "Target.createTarget": () => this.createTab(params),
      "Target.attachToTarget": () => this.attach(this.findTab(params.targetId)),
      "Target.activateTarget": () => this.activate(this.findTab(params.targetId)),
      "Target.closeTarget": () => this.closeTab(this.findTab(params.targetId)),
      "Target.getTargetInfo": () => this.describe(this.findTab(params.targetId)),
      "Tekmil.badge": () => showBadge(params.text, params.isProblem),
    };
    if (!Object.hasOwn(actions, method)) throw new Error(`${method} is not available through the extension`);
    return actions[method]();
  }

  findTab(targetId) {
    for (const tabId of this.tabs.keys()) if (nameOf(tabId) === targetId) return tabId;
    throw new Error("No target with given id found");
  }

  async createTab({ url, background }) {
    const id = this.offeredTab ?? (await chrome.tabs.create({ url, active: !background })).id;
    this.offeredTab = undefined;
    this.tabs.set(id, { isAttached: false });
    return { targetId: nameOf(id) };
  }

  async closeTab(tabId) {
    if (!this.keepsTabs) return chrome.tabs.remove(tabId);
    await chrome.debugger.detach({ tabId }).catch(() => {});
    this.forget(tabId);
  }

  async activate(tabId) {
    const { windowId } = await chrome.tabs.update(tabId, { active: true });
    const { state } = await chrome.windows.get(windowId);
    await chrome.windows.update(windowId, { focused: true, ...(state === "minimized" && { state: "normal" }) });
  }

  async attach(tabId) {
    await chrome.debugger.attach({ tabId }, PROTOCOL);
    this.tabs.set(tabId, { isAttached: true });
    return { sessionId: nameOf(tabId) };
  }

  async describe(tabId) {
    const target = (await chrome.debugger.getTargets()).find((candidate) => candidate.tabId === tabId);
    return { targetInfo: { targetId: nameOf(tabId), type: "page", url: target?.url ?? "" } };
  }

  sendToTab(sessionId, method, params) {
    const child = this.children.get(sessionId);
    return chrome.debugger.sendCommand(child === undefined ? { tabId: this.findTab(sessionId) } : { tabId: child, sessionId }, method, params);
  }

  receive({ tabId, sessionId }, method, params) {
    if (method === "Target.attachedToTarget") this.children.set(params.sessionId, tabId);
    if (method === "Target.detachedFromTarget") this.children.delete(params.sessionId);
    this.emit(method, params, sessionId ?? nameOf(tabId));
  }

  adopt({ id, openerTabId, pendingUrl, url }) {
    if ((pendingUrl || url || "").startsWith("chrome:")) return;
    this.tabs.set(id, { isAttached: false });
    this.emit("Target.targetCreated", { targetInfo: { type: "page", targetId: nameOf(id), openerId: nameOf(openerTabId), canAccessOpener: false } });
  }

  forget(tabId) {
    if (!this.tabs.delete(tabId)) return;
    for (const [sessionId, owner] of this.children) if (owner === tabId) this.children.delete(sessionId);
    this.emit("Target.detachedFromTarget", { sessionId: nameOf(tabId), targetId: nameOf(tabId) });
  }

  end() {
    clearInterval(this.keepAlive);
    for (const [tabId, { isAttached }] of this.tabs) if (isAttached) chrome.debugger.detach({ tabId }).catch(() => {});
    this.tabs.clear();
    this.socket.close();
    connections.delete(this);
  }
}

function readError(error) {
  try {
    return JSON.parse(error.message).message;
  } catch {
    return error.message;
  }
}

function open(address, options) {
  return new Promise((resolve) => {
    const socket = new WebSocket(`ws://${address}`);
    socket.addEventListener("error", () => resolve(false), { once: true });
    socket.addEventListener("open", () => {
      connections.add(new Connection(socket, options));
      resolve(true);
    }, { once: true });
  });
}

const refuse = (address) => fetch(`http://${address}/refused`, { mode: "no-cors" }).then(() => false, () => false);

chrome.runtime.onMessage.addListener(({ address, isAllowed, tabId, isStart }, { url }, respond) => {
  if (isStart) {
    startTekmil().then(respond);
    return true;
  }
  const isDesk = url?.startsWith(chrome.runtime.getURL("popup.html"));
  const answered = isAllowed ? open(address, isDesk ? { offeredTab: tabId, keepsTabs: true } : undefined) : refuse(address);
  answered.then(respond);
  return true;
});
chrome.debugger.onEvent.addListener((source, method, params) => ownerOf(source.tabId)?.receive(source, method, params));
chrome.debugger.onDetach.addListener(({ tabId }, reason) => (reason === "canceled_by_user" ? ownerOf(tabId)?.end() : ownerOf(tabId)?.forget(tabId)));
chrome.tabs.onCreated.addListener((tab) => ownerOf(tab.openerTabId)?.adopt(tab));
chrome.tabs.onRemoved.addListener((tabId) => {
  suggested.delete(tabId);
  ownerOf(tabId)?.forget(tabId);
});
chrome.tabs.onActivated.addListener(({ tabId }) => void suggest(tabId).catch(() => {}));
chrome.tabs.onUpdated.addListener((tabId, { status }) => status === "complete" && void suggest(tabId).catch(() => {}));
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  const isTurkish = chrome.i18n.getUILanguage().startsWith("tr");
  for (const [id, [turkish, english]] of Object.entries(MENU)) chrome.contextMenus.create({ id, title: isTurkish ? turkish : english, contexts: ["selection"] });
});
chrome.contextMenus.onClicked.addListener(({ menuItemId, frameId }, { id }) => void pick(menuItemId, frameId ? -1 : id));
