import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { request } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { EXTENSION_ORIGIN } from "../src/browser/extension-link.js";
import { describeHost, describeLauncher } from "../src/extension/native-host.js";

const BIN = fileURLToPath(new URL("../src/bin.js", import.meta.url));

async function findFreePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("lets only the Tekmil extension start it", () => {
  const { allowed_origins: allowed, path, type } = JSON.parse(describeHost("C:\\Kullanıcılar\\ada\\tekmil-host.bat"));
  assert.deepEqual(allowed, [`${EXTENSION_ORIGIN}/`]);
  assert.equal(path, "C:\\Kullanıcılar\\ada\\tekmil-host.bat");
  assert.equal(type, "stdio");
});

test("writes a launcher that survives spaces and special characters in the path", () => {
  assert.match(describeLauncher("win32", "C:\\Program Files\\node.exe", "C:\\a%b\\bin.js").content, /chcp 65001[^]*"C:\\Program Files\\node\.exe" "C:\\a%%b\\bin\.js" host/);
  assert.match(describeLauncher("linux", "/usr/bin/node", "/home/o'neil/bin.js").content, /^#!\/bin\/sh\nexec '\/usr\/bin\/node' '\/home\/o'\\''neil\/bin\.js' host\n$/);
});

test("answers the extension while the browser is open and ends with it", async () => {
  const home = await mkdtemp(join(tmpdir(), "tekmil-host-"));
  await mkdir(join(home, ".tekmil", "host"), { recursive: true });
  const port = await findFreePort();
  const host = spawn(process.execPath, [BIN, "host"], { env: { ...process.env, HOME: home, USERPROFILE: home, TEKMIL_EXTENSION_PORT: String(port) }, stdio: ["pipe", "pipe", "inherit"] });
  const ended = new Promise((resolve) => host.once("exit", resolve));
  try {
    const message = await new Promise<Buffer>((resolve) => host.stdout.once("data", resolve));
    assert.equal(message.readUInt32LE(0), message.length - 4);
    assert.deepEqual(JSON.parse(message.subarray(4).toString()), { isReady: true });
    const status = await new Promise((resolve, reject) => request({ port, host: "127.0.0.1", path: "/state", method: "POST", headers: { origin: EXTENSION_ORIGIN } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).once("error", reject).end("null"));
    assert.equal(status, 200);
    host.stdin.end();
    assert.equal(await ended, 0);
  } finally {
    host.kill();
    await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
