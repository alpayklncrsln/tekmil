import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname } from "node:path";
import { runPowerShell, runProgram } from "./run-program.js";

const KEY_BYTES = 32;
const OWNER_ONLY = 0o600;
const SERVICE = "tekmil-logins";

type KeyStore = { read(path: string): Promise<string | undefined>; write(path: string, key: string): Promise<void> };

const readText = (path: string) => readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
  if (error.code === "ENOENT") return undefined;
  throw error;
});

async function writeKeyFile(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, { mode: OWNER_ONLY, flag: "wx" });
}

const convertOnWindows = (method: "Protect" | "Unprotect", value: string) =>
  runPowerShell(`Add-Type -AssemblyName System.Security; [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${method}([Convert]::FromBase64String($given), $null, 'CurrentUser'))`, value);

const windowsStore: KeyStore = {
  async read(path) {
    const sealed = await readText(path);
    return sealed && convertOnWindows("Unprotect", sealed);
  },
  write: async (path, key) => writeKeyFile(path, await convertOnWindows("Protect", key)),
};

const macStore: KeyStore = {
  read: (path) => runProgram("security", ["find-generic-password", "-s", SERVICE, "-a", `${userInfo().username} ${path}`, "-w"]).catch(() => undefined),
  async write(path, key) {
    await runProgram("security", ["-i"], `add-generic-password -s ${SERVICE} -a "${userInfo().username} ${path}" -w ${key}\n`);
  },
};

const fileStore: KeyStore = { read: readText, write: writeKeyFile };

const STORES: Partial<Record<NodeJS.Platform, KeyStore>> = { win32: windowsStore, darwin: macStore };

export async function obtainKey(path: string): Promise<Buffer> {
  const store = STORES[process.platform] ?? fileStore;
  const known = await store.read(path);
  if (known) return Buffer.from(known, "base64");
  await store.write(path, randomBytes(KEY_BYTES).toString("base64")).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") throw error;
  });
  const created = await store.read(path);
  if (!created) throw new Error("The key that protects saved logins could not be kept on this computer");
  return Buffer.from(created, "base64");
}
