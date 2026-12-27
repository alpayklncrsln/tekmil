import type { Settings } from "../config/settings.js";
import type { PageTarget } from "./page-target.js";
import { sleep } from "../shared/time.js";

const RESOURCE_TYPES = { image: "Image", font: "Font", media: "Media", stylesheet: "Stylesheet" } as const;
const CONDITIONS = ["online", "slow", "offline"] as const;
const UNLIMITED = -1;

export type NetworkCondition = (typeof CONDITIONS)[number];
export type MockResponse = { url: string; bodyContains?: string; replace?: Record<string, string>; status?: number; body: string; delayMs: number };

type PausedRequest = {
  requestId: string;
  request: { url: string; postData?: string };
  resourceType: string;
  responseStatusCode?: number;
  responseHeaders?: { name: string; value: string }[];
};

const BODY_HEADERS = ["content-encoding", "content-length", "transfer-encoding"];

export const NETWORK_CONDITIONS = CONDITIONS;

function toExpression(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`);
}

function detectType(body: string): string {
  try {
    JSON.parse(body);
    return "application/json";
  } catch {
    return "text/plain; charset=utf-8";
  }
}

export class RequestInterceptor {
  private mocks: MockResponse[] = [];
  private condition: NetworkCondition = "online";

  private constructor(private target: PageTarget, private settings: Settings["network"]) {}

  static async attach(target: PageTarget, settings: Settings["network"]): Promise<RequestInterceptor> {
    const interceptor = new RequestInterceptor(target, settings);
    target.on("Fetch.requestPaused", (event) => void interceptor.handle(event).catch(() => {}));
    await interceptor.applyRules();
    return interceptor;
  }

  async mock(response: MockResponse): Promise<void> {
    this.mocks = [response, ...this.mocks.filter(({ url, bodyContains }) => url !== response.url || bodyContains !== response.bodyContains)];
    await this.applyRules();
  }

  async setCondition(condition: NetworkCondition): Promise<void> {
    if (condition === this.condition) return;
    this.condition = condition;
    const { latencyMs, kilobytesPerSecond } = this.settings.slow;
    const isSlow = condition === "slow";
    const throughput = isSlow ? kilobytesPerSecond * 1_000 : UNLIMITED;
    await this.target.send("Network.emulateNetworkConditions", {
      offline: condition === "offline",
      latency: isSlow ? latencyMs : 0,
      downloadThroughput: throughput,
      uploadThroughput: throughput,
    });
  }

  async reset(): Promise<void> {
    await this.setCondition("online");
    if (!this.mocks.length) return;
    this.mocks = [];
    await this.applyRules();
  }

  private async applyRules(): Promise<void> {
    const { blockedResources, blockedUrls } = this.settings;
    const patterns = [
      ...this.mocks.map(({ url, replace }) => ({ urlPattern: url, requestStage: replace ? "Response" : "Request" })),
      ...blockedResources.map((resource) => ({ resourceType: RESOURCE_TYPES[resource] })),
      ...blockedUrls.map((urlPattern) => ({ urlPattern })),
    ];
    if (patterns.length) await this.target.send("Fetch.enable", { patterns });
    else await this.target.send("Fetch.disable");
  }

  async removeMock(url: string): Promise<void> {
    this.mocks = this.mocks.filter((mock) => mock.url !== url);
    await this.applyRules();
  }

  private async handle(event: PausedRequest): Promise<void> {
    const { requestId, request: { url, postData = "" }, responseStatusCode } = event;
    const isResponse = responseStatusCode !== undefined;
    const mock = this.mocks.find(({ url: pattern, bodyContains = "", replace }) => Boolean(replace) === isResponse && toExpression(pattern).test(url) && postData.includes(bodyContains));
    if (mock?.replace) return this.changeResponse(event, mock.replace);
    if (mock) return this.answer(requestId, mock);
    if (!isResponse && this.isBlocked(event)) await this.target.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
    else await this.target.send("Fetch.continueRequest", { requestId });
  }

  private isBlocked({ request, resourceType }: PausedRequest): boolean {
    const { blockedResources, blockedUrls } = this.settings;
    return blockedResources.some((resource) => RESOURCE_TYPES[resource] === resourceType) || blockedUrls.some((pattern) => toExpression(pattern).test(request.url));
  }

  private async changeResponse({ requestId, responseStatusCode, responseHeaders = [] }: PausedRequest, replace: Record<string, string>): Promise<void> {
    const { body, base64Encoded } = await this.target.send("Fetch.getResponseBody", { requestId });
    const original = base64Encoded ? Buffer.from(body, "base64").toString() : body;
    const changed = Object.entries(replace).reduce((text, [from, to]) => text.replaceAll(from, () => to), original);
    await this.target.send("Fetch.fulfillRequest", {
      requestId,
      responseCode: responseStatusCode,
      responseHeaders: responseHeaders.filter(({ name }) => !BODY_HEADERS.includes(name.toLowerCase())),
      body: Buffer.from(changed).toString("base64"),
    });
  }

  private async answer(requestId: string, { status = 200, body, delayMs }: MockResponse): Promise<void> {
    await sleep(delayMs);
    await this.target.send("Fetch.fulfillRequest", {
      requestId,
      responseCode: status,
      responseHeaders: [
        { name: "content-type", value: detectType(body) },
        ...["origin", "headers", "methods"].map((part) => ({ name: `access-control-allow-${part}`, value: "*" })),
      ],
      body: Buffer.from(body).toString("base64"),
    });
  }
}
