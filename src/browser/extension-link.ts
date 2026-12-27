import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { acceptSocket, type MessageSocket } from "../shared/socket-server.js";
import { describeProfileArguments, type UserInstallation } from "./user-profiles.js";

export const EXTENSION_ID = "kfkhiifflaihjjfmldlmhljkeaecfikh";
export const EXTENSION_DIRECTORY = fileURLToPath(new URL("../../../extension", import.meta.url));

const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const PAGE_TIMEOUT_MS = 15_000;
const FORBIDDEN = 403;
const NO_CONTENT = 204;

const NOT_INSTALLED = `The Tekmil extension did not answer in the chosen profile. The user must install it there once: open chrome://extensions in that profile, turn on developer mode, choose "Load unpacked" and pick ${EXTENSION_DIRECTORY}. Ask them, then run again`;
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
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<MessageSocket>((resolve, reject) => {
      const giveUpAfter = (timeoutMs: number, reason: string): void => {
        clearTimeout(timer);
        timer = setTimeout(() => reject(new Error(reason)), timeoutMs);
      };
      server.on("request", ({ url }, response) => {
        const isOpened = url === `/${key}/opened`;
        const isRefused = url === `/${key}/refused`;
        response.writeHead(isOpened || isRefused ? NO_CONTENT : FORBIDDEN).end();
        if (isOpened) giveUpAfter(approvalTimeoutMs, NOT_ANSWERED);
        if (isRefused) reject(new Error(REFUSED));
      });
      server.on("upgrade", (request, stream, head) => {
        if (request.url !== `/${key}` || request.headers.origin !== EXTENSION_ORIGIN) return void stream.destroy();
        resolve(acceptSocket(request, stream, head));
      });
      giveUpAfter(PAGE_TIMEOUT_MS, NOT_INSTALLED);
      execFile(installation.executable, [...describeProfileArguments(installation, profile), `${EXTENSION_ORIGIN}/connect.html#${address}`], () => {});
    });
  } finally {
    clearTimeout(timer);
    server.close();
  }
}
