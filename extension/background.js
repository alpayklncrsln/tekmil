const PROTOCOL = "1.3";
const KEEP_ALIVE_MS = 20_000;

let connection;

const nameOf = (tabId) => `tab-${tabId}`;

class Connection {
  tabs = new Map();
  children = new Map();

  constructor(socket) {
    this.socket = socket;
    this.keepAlive = setInterval(() => this.emit("Tekmil.alive", {}), KEEP_ALIVE_MS);
    socket.addEventListener("message", ({ data }) => this.answer(JSON.parse(data)));
    socket.addEventListener("close", () => {
      chrome.tabs.remove([...this.tabs.keys()]).catch(() => {});
      this.end();
    });
  }

  emit(method, params, sessionId) {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ method, params, sessionId }));
  }

  async answer({ id, method, params, sessionId }) {
    try {
      const result = await (sessionId && !method.startsWith("Browser.") ? this.sendToTab(sessionId, method, params) : this.manage(method, params));
      this.socket.send(JSON.stringify({ id, result: result ?? {} }));
    } catch (error) {
      this.socket.send(JSON.stringify({ id, error: { message: readError(error) } }));
    }
  }

  manage(method, params) {
    const actions = {
      "Browser.getVersion": () => ({ userAgent: navigator.userAgent, product: navigator.userAgent.match(/Chrome\/\S+/)?.[0] ?? "" }),
      "Target.setDiscoverTargets": () => ({}),
      "Target.createTarget": () => this.createTab(params),
      "Target.attachToTarget": () => this.attach(this.findTab(params.targetId)),
      "Target.activateTarget": () => this.activate(this.findTab(params.targetId)),
      "Target.closeTarget": () => chrome.tabs.remove(this.findTab(params.targetId)),
      "Target.getTargetInfo": () => this.describe(this.findTab(params.targetId)),
    };
    if (!Object.hasOwn(actions, method)) throw new Error(`${method} is not available through the extension`);
    return actions[method]();
  }

  findTab(targetId) {
    for (const tabId of this.tabs.keys()) if (nameOf(tabId) === targetId) return tabId;
    throw new Error("No target with given id found");
  }

  async createTab({ url, background }) {
    const { id } = await chrome.tabs.create({ url, active: !background });
    this.tabs.set(id, { isAttached: false });
    return { targetId: nameOf(id) };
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
    if (!this.tabs.has(tabId)) return;
    if (method === "Target.attachedToTarget") this.children.set(params.sessionId, tabId);
    if (method === "Target.detachedFromTarget") this.children.delete(params.sessionId);
    this.emit(method, params, sessionId ?? nameOf(tabId));
  }

  adopt({ id, openerTabId, pendingUrl, url }) {
    if (!this.tabs.has(openerTabId) || (pendingUrl || url || "").startsWith("chrome:")) return;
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
    if (connection === this) connection = undefined;
  }
}

function readError(error) {
  try {
    return JSON.parse(error.message).message;
  } catch {
    return error.message;
  }
}

function open(address) {
  return new Promise((resolve) => {
    const socket = new WebSocket(`ws://${address}`);
    socket.addEventListener("error", () => resolve(false), { once: true });
    socket.addEventListener("open", () => {
      connection?.end();
      connection = new Connection(socket);
      resolve(true);
    }, { once: true });
  });
}

chrome.runtime.onMessage.addListener(({ address, isAllowed }, _, respond) => {
  const answered = isAllowed ? open(address) : fetch(`http://${address}/refused`, { mode: "no-cors" }).then(() => false, () => false);
  answered.then(respond);
  return true;
});
chrome.debugger.onEvent.addListener((source, method, params) => connection?.receive(source, method, params));
chrome.debugger.onDetach.addListener(({ tabId }, reason) => (reason === "canceled_by_user" ? connection?.end() : connection?.forget(tabId)));
chrome.tabs.onCreated.addListener((tab) => connection?.adopt(tab));
chrome.tabs.onRemoved.addListener((tabId) => connection?.forget(tabId));
