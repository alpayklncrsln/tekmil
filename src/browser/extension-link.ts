import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { acceptSocket, type MessageSocket } from "../shared/socket-server.js";
import { isFirefox } from "./browser-engine.js";
import { describeProfileArguments, type UserInstallation } from "./user-profiles.js";

export const EXTENSION_ID = "kfkhiifflaihjjfmldlmhljkeaecfikh";
export const EXTENSION_DIRECTORY = fileURLToPath(new URL("../../../extension", import.meta.url));

export const FIREFOX_EXTENSION_DIRECTORY = fileURLToPath(new URL("../../firefox-extension", import.meta.url));

type ExtensionKind = { isOrigin(origin?: string): boolean; pageFor(address: string): string; needsBlankPage: boolean; installation: string };

export const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const CONNECT_PATH = "/tekmil-connect";
const BLANK_PATH = "/blank";
const BLANK_PAGE = "<!doctype html><html><head><title></title></head><body></body></html>";
const PAGE_TIMEOUT_MS = 15_000;
const FORBIDDEN = 403;
const NO_CONTENT = 204;

const CHROMIUM: ExtensionKind = {
  isOrigin: (origin) => origin === EXTENSION_ORIGIN,
  pageFor: (address) => `${EXTENSION_ORIGIN}/connect.html#${address}`,
  needsBlankPage: false,
  installation: `The user must install it there once: open chrome://extensions in that profile, turn on developer mode, choose "Load unpacked" and pick ${EXTENSION_DIRECTORY}`,
};
const FIREFOX: ExtensionKind = {
  isOrigin: (origin) => Boolean(origin?.startsWith("moz-extension://")),
  pageFor: (address) => `http://${address}${CONNECT_PATH}`,
  needsBlankPage: true,
  installation: `The user must load it there: open about:debugging#/runtime/this-firefox in that profile, choose "Load Temporary Add-on" and pick ${join(FIREFOX_EXTENSION_DIRECTORY, "manifest.json")}. Firefox forgets it when it closes unless Mozilla has signed it`,
};
const WAITING_PAGE = "<!doctype html><html lang=\"tr\"><meta charset=\"utf-8\"><title>Tekmil</title><p>Tekmil eklentisi bekleniyor. Bu sayfa değişmezse eklenti bu Firefox profilinde kurulu değil.</p></html>";

const describeMissing = ({ installation }: ExtensionKind): string => `The Tekmil extension did not answer in the chosen profile. ${installation}. Ask them, then run again`;
const NOT_ANSWERED = "The user did not answer the permission page that Tekmil opened in their browser. Ask them to choose \"İzin ver\" there, then run again";
const REFUSED = "The user refused the connection to their browser. Do not retry without asking them";

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
  });
}

export async function openExtensionLink(installation: UserInstallation, profile: string, approvalTimeoutMs: number): Promise<MessageSocket> {
  const key = randomUUID();
  const server = createServer();
  const port = await listen(server);
  const address = `127.0.0.1:${port}/${key}`;
  const kind = isFirefox(installation.executable) ? FIREFOX : CHROMIUM;
  let timer: NodeJS.Timeout | undefined;
  let link: MessageSocket | undefined;
  try {
    link = await new Promise<MessageSocket>((resolve, reject) => {
      const giveUpAfter = (timeoutMs: number, reason: string): void => {
        clearTimeout(timer);
        timer = setTimeout(() => reject(new Error(reason)), timeoutMs);
      };
      server.on("request", ({ url }, response) => {
        if (url === `/${key}${CONNECT_PATH}`) return void response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(WAITING_PAGE);
        if (url === BLANK_PATH && kind.needsBlankPage) return void response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(BLANK_PAGE);
        const isOpened = url === `/${key}/opened`;
        const isRefused = url === `/${key}/refused`;
        response.writeHead(isOpened || isRefused ? NO_CONTENT : FORBIDDEN).end();
        if (isOpened) giveUpAfter(approvalTimeoutMs, NOT_ANSWERED);
        if (isRefused) reject(new Error(REFUSED));
      });
      server.on("upgrade", (request, stream, head) => {
        if (link || request.url !== `/${key}` || !kind.isOrigin(request.headers.origin)) return void stream.destroy();
        resolve(acceptSocket(request, stream, head));
      });
      giveUpAfter(PAGE_TIMEOUT_MS, describeMissing(kind));
      execFile(installation.executable, [...describeProfileArguments(installation, profile), kind.pageFor(address)], () => {});
    });
    return link;
  } finally {
    clearTimeout(timer);
    if (link && kind.needsBlankPage) {
      server.unref();
      link.addEventListener("close", () => server.close());
    } else {
      server.close();
    }
  }
}
