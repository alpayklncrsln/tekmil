const MAX_BODIES = 50;
const MAX_BODY_BYTES = 5_000_000;
const DESTINATIONS = { main_frame: "document", sub_frame: "iframe", image: "image", imageset: "image", font: "font", stylesheet: "style", script: "script", media: "video" };
const NO_FAKE_ANSWER = "The Firefox extension cannot give fake server answers; use Chrome, Edge or Brave, or a separate Firefox without `browser.connect`";

const toBase64 = (chunks) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",") + 1));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(new Blob(chunks));
});

class TabNetwork {
  bodies = new Map();
  intercepts = new Map();
  paused = new Map();
  listeners = new Map();
  nextId = 0;

  constructor(emit, navigationOf) {
    this.emit = emit;
    this.navigationOf = navigationOf;
  }

  get actions() {
    return {
      "network.addDataCollector": () => ({ collector: "all" }),
      "network.getData": ({ request }) => this.readBody(request),
      "network.addIntercept": ({ contexts }) => {
        const intercept = `intercept-${++this.nextId}`;
        this.intercepts.set(intercept, toPlace(contexts[0]).tabId);
        return { intercept };
      },
      "network.removeIntercept": ({ intercept }) => { this.intercepts.delete(intercept); },
      "network.continueRequest": ({ request }) => this.release(request, {}),
      "network.failRequest": ({ request }) => this.release(request, { cancel: true }),
      "network.provideResponse": ({ request }) => {
        this.release(request, { cancel: true });
        throw new Error(NO_FAKE_ANSWER);
      },
      "tekmil.fetch": ({ url }) => this.fetch(url),
    };
  }

  watch(tabId) {
    const filter = { urls: ["<all_urls>"], tabId };
    const { onBeforeRequest, onResponseStarted, onCompleted, onErrorOccurred } = browser.webRequest;
    const added = [
      [onBeforeRequest, (details) => this.start(details), ["blocking"]],
      [onResponseStarted, (details) => this.tell("network.responseStarted", details, { response: this.describeResponse(details) }), ["responseHeaders"]],
      [onCompleted, (details) => this.tell("network.responseCompleted", details, { response: this.describeResponse(details) }), ["responseHeaders"]],
      [onErrorOccurred, (details) => this.tell("network.fetchError", details, { errorText: details.error }), undefined],
    ];
    for (const [event, listener, extra] of added) event.addListener(listener, filter, ...(extra ? [extra] : []));
    this.listeners.set(tabId, added);
  }

  forget(tabId) {
    this.listeners.get(tabId)?.forEach(([event, listener]) => event.removeListener(listener));
    this.listeners.delete(tabId);
    for (const [intercept, owner] of this.intercepts) if (owner === tabId) this.intercepts.delete(intercept);
  }

  end() {
    [...this.listeners.keys()].forEach((tabId) => this.forget(tabId));
    [...this.paused.keys()].forEach((request) => this.release(request, {}));
  }

  start(details) {
    const { requestId, tabId, type } = details;
    if (type === "xmlhttprequest") this.keepBody(requestId);
    const isBlocked = [...this.intercepts.values()].includes(tabId);
    const answer = isBlocked ? new Promise((resolve) => this.paused.set(requestId, resolve)) : undefined;
    this.tell("network.beforeRequestSent", details, { isBlocked });
    return answer;
  }

  release(request, answer) {
    this.paused.get(request)?.(answer);
    this.paused.delete(request);
  }

  keepBody(requestId) {
    const filter = browser.webRequest.filterResponseData(requestId);
    const body = { chunks: [], size: 0 };
    body.finished = new Promise((resolve) => {
      filter.ondata = ({ data }) => {
        filter.write(data);
        body.size += data.byteLength;
        if (body.size <= MAX_BODY_BYTES) body.chunks.push(data.slice(0));
      };
      filter.onstop = () => { filter.close(); resolve(); };
      filter.onerror = () => resolve();
    });
    this.bodies.set(requestId, body);
    if (this.bodies.size > MAX_BODIES) this.bodies.delete(this.bodies.keys().next().value);
  }

  async readBody(request) {
    const body = this.bodies.get(request);
    if (!body) throw new Error("no such network data");
    await body.finished;
    return { bytes: { type: "base64", value: await toBase64(body.chunks) } };
  }

  async fetch(url) {
    const response = await fetch(url, { credentials: "include" });
    return { isSuccess: response.ok, data: response.ok ? await toBase64([await response.arrayBuffer()]) : "" };
  }

  describeResponse({ url, statusCode, responseHeaders = [], responseSize = 0 }) {
    return {
      url,
      status: statusCode,
      headers: responseHeaders.map(({ name, value = "" }) => ({ name, value: { type: "string", value } })),
      bodySize: Math.max(responseSize, 0),
      content: { size: Math.max(responseSize, 0) },
    };
  }

  tell(method, { requestId, url, method: verb, type, tabId, frameId }, details) {
    this.emit(method, {
      context: toContext(tabId, frameId),
      navigation: type === "main_frame" ? this.navigationOf(tabId) : null,
      isBlocked: false,
      request: { request: requestId, url, method: verb, destination: DESTINATIONS[type] ?? "", initiatorType: type === "xmlhttprequest" ? type : null },
      ...details,
    });
  }
}
