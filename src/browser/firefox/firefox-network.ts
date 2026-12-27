import type { BidiConnection } from "./bidi-connection.js";
import { toErrorText } from "./firefox-errors.js";
import type { FirefoxPages } from "./firefox-pages.js";
import type { Commands, FirefoxTabs } from "./firefox-tabs.js";
import { toStackTrace } from "./remote-values.js";

type Header = { name: string; value: { type: string; value: string } };
type NetworkEvent = {
  context: string | null;
  navigation: string | null;
  isBlocked: boolean;
  request: { request: string; url: string; method: string; destination: string; initiatorType: string | null };
  response?: { status: number; url: string; headers: Header[]; bytesReceived: number; content: { size: number }; bodySize: number | null };
  initiator?: { type: string; stackTrace?: { callFrames: object[] } };
  errorText?: string;
};
type Pattern = { urlPattern?: string; resourceType?: string; requestStage?: string };
type Rules = { patterns: Pattern[]; intercept: string };

const MAX_BODY_BYTES = 20_000_000;
const TYPES: Record<string, string> = { document: "Document", iframe: "Document", frame: "Document", image: "Image", font: "Font", style: "Stylesheet", script: "Script", audio: "Media", video: "Media" };
const INITIATORS: Record<string, string> = { fetch: "Fetch", xmlhttprequest: "XHR" };
const BLOCKED = "net::ERR_BLOCKED_BY_CLIENT";
const NO_REPLACING = "Firefox cannot change a part of the server's real answer; give the whole answer as `body`, or use Chrome, Edge or Brave";
const NO_SLOW_NETWORK = "Firefox cannot imitate a slow network; use Chrome, Edge or Brave";

const toExpression = (pattern: string): RegExp => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);

const toResourceType = ({ request, initiator }: NetworkEvent): string =>
  initiator?.type === "preflight" ? "Preflight" : TYPES[request.destination] ?? INITIATORS[request.initiatorType ?? ""] ?? "Other";

export class FirefoxNetwork {
  private rules = new Map<string, Rules>();
  private blocked = new Set<string>();

  constructor(private connection: BidiConnection, private tabs: FirefoxTabs, private pages: FirefoxPages) {
    connection.on("network.beforeRequestSent", (event: NetworkEvent) => this.announce(event));
    connection.on("network.responseStarted", (event: NetworkEvent) => this.respond(event));
    connection.on("network.responseCompleted", (event: NetworkEvent) => this.finish(event));
    connection.on("network.fetchError", (event: NetworkEvent) => this.fail(event));
  }

  readonly commands: Commands = {
    "Network.enable": () => ({}),
    "Network.getResponseBody": ({ requestId }) => this.readBody(requestId),
    "Network.emulateNetworkConditions": ({ offline, latency, downloadThroughput }, context) => {
      if (latency > 0 || downloadThroughput > 0) throw new Error(NO_SLOW_NETWORK);
      return this.connection.send("emulation.setNetworkConditions", { networkConditions: offline ? { type: "offline" } : null, contexts: [context] });
    },
    "Fetch.enable": ({ patterns }, context) => this.intercept(patterns, context),
    "Fetch.disable": (_, context) => this.stopIntercepting(context),
    "Fetch.continueRequest": ({ requestId }) => this.connection.send("network.continueRequest", { request: requestId }),
    "Fetch.failRequest": ({ requestId }) => {
      this.blocked.add(requestId);
      return this.connection.send("network.failRequest", { request: requestId });
    },
    "Fetch.fulfillRequest": ({ requestId, responseCode, responseHeaders, body }) => this.connection.send("network.provideResponse", {
      request: requestId,
      statusCode: responseCode,
      reasonPhrase: "OK",
      headers: responseHeaders.map(({ name, value }: { name: string; value: string }) => ({ name, value: { type: "string", value } })),
      body: { type: "base64", value: body },
    }),
  };

  async start(): Promise<void> {
    await this.connection.send("network.addDataCollector", { dataTypes: ["request", "response"], maxEncodedDataSize: MAX_BODY_BYTES });
  }

  private announce(event: NetworkEvent): void {
    const { context, request, initiator } = event;
    const type = toResourceType(event);
    this.tabs.notify(context, "Network.requestWillBeSent", {
      requestId: request.request,
      request: { url: request.url, method: request.method },
      type,
      frameId: context,
      documentURL: this.tabs.urlOf(context ?? ""),
      initiator: { stack: toStackTrace(initiator?.stackTrace) },
    });
    if (event.isBlocked) void this.pause(event, type).catch(() => {});
  }

  private async pause({ context, request: { request: requestId, url } }: NetworkEvent, type: string): Promise<void> {
    const rules = context ? this.rules.get(this.tabs.topOf(context)) : undefined;
    const isWanted = rules?.patterns.some(({ urlPattern, resourceType }) => (urlPattern === undefined || toExpression(urlPattern).test(url)) && (resourceType === undefined || resourceType === type));
    if (!isWanted) return void await this.connection.send("network.continueRequest", { request: requestId });
    const postData = await this.readData("request", requestId).then(({ body, base64Encoded }) => (base64Encoded ? Buffer.from(body, "base64").toString() : body), () => "");
    this.tabs.notify(context, "Fetch.requestPaused", { requestId, request: { url, postData }, resourceType: type });
  }

  private respond(event: NetworkEvent): void {
    const { context, request, response } = event;
    if (!response) return;
    this.tabs.notify(context, "Network.responseReceived", {
      requestId: request.request,
      type: toResourceType(event),
      frameId: context,
      response: { status: response.status, url: response.url, headers: Object.fromEntries(response.headers.map(({ name, value }) => [name, value.value])) },
    });
  }

  private finish({ context, request: { request: requestId }, response }: NetworkEvent): void {
    const dataLength = response?.content.size || response?.bodySize || 0;
    this.tabs.notify(context, "Network.dataReceived", { requestId, dataLength });
    this.tabs.notify(context, "Network.loadingFinished", { requestId });
  }

  private fail({ context, navigation, request: { request: requestId }, errorText }: NetworkEvent): void {
    const isBlocked = this.blocked.delete(requestId);
    const text = isBlocked ? BLOCKED : toErrorText(errorText);
    if (navigation) this.pages.noteFailure(navigation, text);
    this.tabs.notify(context, "Network.loadingFailed", { requestId, errorText: text, canceled: errorText === "NS_BINDING_ABORTED" });
  }

  private async readBody(request: string): Promise<{ body: string; base64Encoded: boolean }> {
    return this.readData("response", request);
  }

  private async readData(dataType: string, request: string): Promise<{ body: string; base64Encoded: boolean }> {
    const { bytes } = await this.connection.send("network.getData", { dataType, request });
    return { body: bytes.value, base64Encoded: bytes.type === "base64" };
  }

  private async intercept(patterns: Pattern[], context: string): Promise<void> {
    if (patterns.some(({ requestStage }) => requestStage === "Response")) throw new Error(NO_REPLACING);
    const known = this.rules.get(context);
    const intercept = known?.intercept ?? (await this.connection.send("network.addIntercept", { phases: ["beforeRequestSent"], contexts: [context] })).intercept;
    this.rules.set(context, { patterns, intercept });
  }

  private async stopIntercepting(context: string): Promise<void> {
    const known = this.rules.get(context);
    this.rules.delete(context);
    if (known) await this.connection.send("network.removeIntercept", { intercept: known.intercept });
  }
}
