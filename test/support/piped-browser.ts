import { spawn, type ChildProcess } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import { CdpClient } from "../../src/browser/cdp-client.js";
import type { MessageSocket, SocketListener } from "../../src/shared/socket-server.js";

const END = "\0";

function openPipe(input: Writable, output: Readable): MessageSocket {
  let rest = "";
  const listeners: SocketListener[] = [];
  output.setEncoding("utf8").on("data", (chunk: string) => {
    const messages = (rest + chunk).split(END);
    rest = messages.pop()!;
    for (const data of messages) listeners.forEach((listener) => listener({ data }));
  });
  return {
    send: (text) => void input.write(text + END),
    close: () => void input.end(),
    addEventListener: (type, listener) => void (type === "message" ? listeners.push(listener) : output.once("close", () => listener({}))),
  };
}

export function startPipedBrowser(executable: string, userDataDirectory: string): { process: ChildProcess; client: CdpClient } {
  const process = spawn(executable, [
    `--user-data-dir=${userDataDirectory}`, "--profile-directory=Default", "--window-position=-2400,0", "--no-first-run", "--no-default-browser-check",
    "--remote-debugging-pipe", "--enable-unsafe-extension-debugging", "about:blank",
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const client = new CdpClient(openPipe(process.stdio[3] as Writable, process.stdio[4] as Readable));
  return { process, client };
}
