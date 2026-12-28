import { mkdir, mkdtemp, open, readdir, realpath, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const OWNED_PROFILE = /^tekmil-(\d+)-/;
const SNAP_PROGRAM = /\/snap\/(?:bin\/)?([\w-]+)/;
const LONGEST_LAUNCHER_BYTES = 4_096;
const LANDING_DIRECTORY = "tekmil-downloads";

export type BrowserProfile = { path: string; landingDirectory?: string };

function isRunning(processId: number): boolean {
  try {
    return process.kill(processId, 0);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export const removeProfile = (path: string, maxRetries = 10): Promise<void> =>
  rm(path, { recursive: true, force: true, maxRetries, retryDelay: 200 }).catch(() => {});

export function findSnapName(paths: string[], launcherText: string): string | undefined {
  const script = launcherText.startsWith("#!") ? launcherText : "";
  return [...paths, script].map((text) => SNAP_PROGRAM.exec(text)?.[1]).find(Boolean);
}

async function readStart(path: string): Promise<string> {
  const file = await open(path);
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(LONGEST_LAUNCHER_BYTES), 0, LONGEST_LAUNCHER_BYTES, 0);
    return buffer.toString("latin1", 0, bytesRead);
  } finally {
    await file.close();
  }
}

async function findSnapRoot(executable: string): Promise<string | undefined> {
  if (process.platform !== "linux") return undefined;
  const [target, start] = await Promise.all([realpath(executable).catch(() => executable), readStart(executable).catch(() => "")]);
  const snapName = findSnapName([executable, target], start);
  if (!snapName) return undefined;
  const root = join(homedir(), "snap", snapName, "common");
  await mkdir(root, { recursive: true });
  return root;
}

async function removeAbandonedProfiles(root: string): Promise<void> {
  const names = await readdir(root).catch(() => []);
  const abandoned = names.filter((name) => {
    const owner = OWNED_PROFILE.exec(name)?.[1];
    return owner !== undefined && !isRunning(Number(owner));
  });
  await Promise.all(abandoned.map((name) => removeProfile(join(root, name), 0)));
}

export async function createProfile(executable: string): Promise<BrowserProfile> {
  const snapRoot = await findSnapRoot(executable);
  const root = snapRoot ?? tmpdir();
  void removeAbandonedProfiles(root);
  const path = await mkdtemp(join(root, `tekmil-${process.pid}-`));
  return { path, landingDirectory: snapRoot && join(path, LANDING_DIRECTORY) };
}
