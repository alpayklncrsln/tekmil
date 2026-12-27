const KEEP_ALIVE_MS = 20_000;
const BLANK = "about:blank";
const ERROR_PAGE = /^about:(neterror|certerror|httpsonlyerror|blocked)/;
const CANCELLED = "NS_BINDING_ABORTED";
const ANSWER_NOTICE_MS = 1_000;
const RESTART_MS = 150;
const NO_COOKIES = "The Firefox extension may not read cookies, so `request` steps do not work in the user's own Firefox; open the address with `goto` or use a separate Firefox without `browser.connect`";
const CONNECT_PATH = "/tekmil-connect";

let connection;

const withoutHash = (url) => url.split("#")[0];

class Connection {
  tabs = new Map();
  frames = new Set();

  constructor(socket, address) {
    this.socket = socket;
    this.blank = `http://${address.split("/")[0]}/blank`;
    this.scripts = new PageScripts((tabId) => this.requireTab(tabId));
    this.network = new TabNetwork((method, params) => this.noteNetwork(method, params), (tabId) => this.tabs.get(tabId)?.navigation ?? null);
    this.actions = { ...this.ownActions, ...this.scripts.actions, ...this.network.actions };
    this.keepAlive = setInterval(() => this.emit("tekmil.alive", {}), KEEP_ALIVE_MS);
    socket.addEventListener("message", ({ data }) => this.answer(JSON.parse(data)));
    socket.addEventListener("close", () => {
      browser.tabs.remove([...this.tabs.keys()]).catch(() => {});
      this.end();
    });
  }

  get ownActions() {
    return {
      "session.new": () => ({ capabilities: { userAgent: navigator.userAgent } }),
      "session.subscribe": () => ({}),
      "browsingContext.create": ({ background }) => this.createTab(!background),
      "browsingContext.close": ({ context }) => browser.tabs.remove(this.requireTab(toPlace(context).tabId)),
      "browsingContext.activate": ({ context }) => this.activate(this.requireTab(toPlace(context).tabId)),
      "browsingContext.getTree": ({ root }) => this.readTree(this.requireTab(toPlace(root).tabId)),
      "browsingContext.navigate": ({ context, url }) => this.navigate(this.requireTab(toPlace(context).tabId), url),
      "browsingContext.traverseHistory": ({ context, delta }) => this.scripts.run(context, "evaluate", { expression: `history.go(${Number(delta)})` }),
      "browsingContext.captureScreenshot": (params) => this.capture(params),
      "storage.getCookies": () => { throw new Error(NO_COOKIES); },
    };
  }

  emit(method, params) {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ method, params }));
  }

  async answer({ id, method, params }) {
    try {
      if (!Object.hasOwn(this.actions, method)) throw new Error(`${method} is not available through the Firefox extension; use a separate Firefox without \`browser.connect\``);
      this.reply({ id, result: await this.actions[method](params) ?? {} });
    } catch ({ message }) {
      this.reply({ id, error: "unknown error", message });
    }
  }

  reply(message) {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  requireTab(tabId) {
    if (!this.tabs.has(tabId)) throw new Error("no such frame");
    return tabId;
  }

  adopt(tabId) {
    if (this.tabs.has(tabId)) return;
    this.tabs.set(tabId, { navigation: null });
    this.network.watch(tabId);
  }

  async createTab(active) {
    const { id } = await browser.tabs.create({ url: this.blank, active });
    this.adopt(id);
    return { context: toContext(id) };
  }

  async activate(tabId) {
    const { windowId } = await browser.tabs.update(tabId, { active: true });
    const { state } = await browser.windows.get(windowId);
    await browser.windows.update(windowId, { focused: true, ...(state === "minimized" && { state: "normal" }) });
  }

  async readTree(tabId) {
    const { url } = await browser.tabs.get(tabId);
    const frames = await browser.webNavigation.getAllFrames({ tabId });
    const childrenOf = (parent) => frames.filter(({ parentFrameId }) => parentFrameId === parent).map((frame) => ({ context: toContext(tabId, frame.frameId), url: frame.url, userContext: "default", children: childrenOf(frame.frameId) }));
    return { contexts: [{ context: toContext(tabId), url, userContext: "default", parent: null, children: childrenOf(0) }] };
  }

  async navigate(tabId, url) {
    const current = (await browser.tabs.get(tabId)).url;
    const isSamePlace = url.includes("#") && withoutHash(url) === withoutHash(current);
    const navigation = isSamePlace ? null : crypto.randomUUID();
    const tab = this.tabs.get(tabId);
    this.settleFailure(tab);
    if (navigation) tab.requested = navigation;
    await browser.tabs.update(tabId, { url });
    return { navigation, url };
  }

  async capture({ context, format, clip }) {
    const { tabId } = toPlace(context);
    const { type = "image/png", quality } = format ?? {};
    const options = { format: type.split("/")[1], scale: 1, ...(quality !== undefined && { quality: Math.round(quality * 100) }), ...(clip && { rect: { x: clip.x, y: clip.y, width: clip.width, height: clip.height } }) };
    const picture = await browser.tabs.captureTab(this.requireTab(tabId), options);
    return { data: picture.slice(picture.indexOf(",") + 1) };
  }

  noteNetwork(method, params) {
    if (params.request.url === this.blank) return;
    this.emit(method, params);
    const tab = this.tabs.get(toPlace(params.context).tabId);
    if (!tab || !params.navigation) return;
    if (method === "network.responseStarted") {
      tab.hasAnswer = true;
      this.releaseCommit(tab);
    }
    if (method === "network.fetchError" && params.errorText !== CANCELLED) {
      tab.isBroken = true;
      this.failCommit(tab);
    }
  }

  noteOpened({ id, openerTabId }) {
    if (!this.tabs.has(openerTabId) || this.tabs.has(id)) return;
    this.adopt(id);
    this.emit("browsingContext.contextCreated", { context: toContext(id), url: BLANK, userContext: "default", parent: null, originalOpener: toContext(openerTabId) });
  }

  noteNavigation(event, details) {
    const { tabId, frameId, parentFrameId } = details;
    const url = details.url === this.blank ? BLANK : details.url;
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    const context = toContext(tabId, frameId);
    if (!frameId) return this.notePage(tab, event, { context, url });
    if (!this.frames.has(context)) {
      this.frames.add(context);
      this.emit("browsingContext.contextCreated", { context, url, userContext: "default", parent: toContext(tabId, parentFrameId) });
    }
    if (event === "navigationCommitted") void this.scripts.prepare(tabId, frameId);
    this.emit(`browsingContext.${event}`, { context, url, navigation: null });
  }

  notePage(tab, event, { context, url }) {
    if (ERROR_PAGE.test(url)) return event === "domContentLoaded" ? this.failCommit(tab) : undefined;
    if (event === "navigationStarted") {
      if (this.isRestarting(tab, url)) return;
      this.beginPage(tab, url);
    }
    if (event === "navigationCommitted") return this.commitPage(tab, { context, url });
    if (event === "navigationFailed") return tab.isCommitted || tab.commit ? undefined : this.failLater(tab, { context, url, navigation: tab.navigation });
    this.releaseCommit(tab);
    this.emit(`browsingContext.${event}`, { context, url, navigation: tab.navigation });
  }

  beginPage(tab, url) {
    const isRequested = url !== BLANK;
    this.dropCommit(tab);
    Object.assign(tab, { navigation: (isRequested && tab.requested) || crypto.randomUUID(), opening: url, isCommitted: false, hasAnswer: false, isBroken: false });
    if (isRequested) tab.requested = undefined;
  }

  commitPage(tab, page) {
    if (tab.requested && page.url !== BLANK) this.beginPage(tab, page.url);
    this.dropCommit(tab);
    const details = { ...page, navigation: tab.navigation };
    tab.commit = { details, timer: setTimeout(() => this.releaseCommit(tab), ANSWER_NOTICE_MS) };
    if (tab.isBroken) this.failCommit(tab);
    else if (tab.hasAnswer || !page.url.startsWith("http")) this.releaseCommit(tab);
  }

  dropCommit(tab) {
    clearTimeout(tab.commit?.timer);
    tab.commit = undefined;
  }

  releaseCommit(tab) {
    if (!tab.commit) return;
    const { details } = tab.commit;
    this.dropCommit(tab);
    this.dropFailure(tab);
    tab.isCommitted = true;
    void this.scripts.prepare(toPlace(details.context).tabId, 0);
    this.emit("browsingContext.navigationCommitted", details);
  }

  failCommit(tab) {
    if (!tab.commit) return;
    const { details } = tab.commit;
    this.dropCommit(tab);
    this.failLater(tab, details);
  }

  isRestarting(tab, url) {
    const isSame = !tab.isCommitted && !tab.commit && !tab.requested && url === tab.opening;
    if (isSame) this.dropFailure(tab);
    else this.settleFailure(tab);
    return isSame;
  }

  dropFailure(tab) {
    clearTimeout(tab.failure?.timer);
    tab.failure = undefined;
  }

  settleFailure(tab) {
    if (!tab.failure) return;
    const { details } = tab.failure;
    this.dropFailure(tab);
    this.emit("browsingContext.navigationFailed", details);
  }

  failLater(tab, details) {
    if (details.url !== tab.opening) return;
    this.dropFailure(tab);
    const settle = async () => {
      if (!tab.requested) await browser.tabs.update(toPlace(details.context).tabId, { url: this.blank }).catch(() => {});
      this.settleFailure(tab);
    };
    tab.failure = { details, timer: setTimeout(settle, RESTART_MS) };
  }

  receive({ channel, data }, tabId, frameId) {
    if (this.tabs.has(tabId)) this.emit("script.message", { channel, data, source: { context: toContext(tabId, frameId) } });
  }

  forget(tabId) {
    if (!this.tabs.delete(tabId)) return;
    this.network.forget(tabId);
    this.scripts.forget(tabId);
    this.emit("browsingContext.contextDestroyed", { context: toContext(tabId) });
  }

  end() {
    clearInterval(this.keepAlive);
    this.network.end();
    this.tabs.clear();
    this.socket.close();
    if (connection === this) connection = undefined;
  }
}

function open(address) {
  return new Promise((resolve) => {
    const socket = new WebSocket(`ws://${address}`);
    socket.addEventListener("error", () => resolve(false), { once: true });
    socket.addEventListener("open", () => {
      connection?.end();
      connection = new Connection(socket, address);
      resolve(true);
    }, { once: true });
  });
}

const refuse = (address) => fetch(`http://${address}/refused`, { mode: "no-cors" }).then(() => false, () => false);

browser.runtime.onMessage.addListener((message, { id, tab, frameId, url }) => {
  if (id !== browser.runtime.id) return undefined;
  if (message.channel) return connection?.receive(message, tab.id, frameId);
  if (!url.startsWith(browser.runtime.getURL("connect.html"))) return undefined;
  return message.isAllowed ? open(message.address) : refuse(message.address);
});

browser.webNavigation.onCompleted.addListener(({ tabId, frameId, url }) => {
  const { host, pathname } = new URL(url);
  if (frameId === 0 && pathname.endsWith(CONNECT_PATH)) browser.tabs.update(tabId, { url: `${browser.runtime.getURL("connect.html")}#${host}${pathname.slice(0, -CONNECT_PATH.length)}` });
}, { url: [{ hostEquals: "127.0.0.1", pathSuffix: CONNECT_PATH }] });

const NAVIGATION_EVENTS = {
  onBeforeNavigate: "navigationStarted",
  onCommitted: "navigationCommitted",
  onDOMContentLoaded: "domContentLoaded",
  onCompleted: "load",
  onErrorOccurred: "navigationFailed",
  onReferenceFragmentUpdated: "fragmentNavigated",
  onHistoryStateUpdated: "historyUpdated",
};
for (const [name, event] of Object.entries(NAVIGATION_EVENTS)) browser.webNavigation[name].addListener((details) => connection?.noteNavigation(event, details));
browser.tabs.onCreated.addListener((tab) => connection?.noteOpened(tab));
browser.tabs.onRemoved.addListener((tabId) => connection?.forget(tabId));
