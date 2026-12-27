import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OWNED_PROFILE = /^tekmil-(\d+)-/;

function isRunning(processId: number): boolean {
  try {
    return process.kill(processId, 0);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export const removeProfile = (path: string, maxRetries = 10): Promise<void> =>
  rm(path, { recursive: true, force: true, maxRetries, retryDelay: 200 }).catch(() => {});

async function removeAbandonedProfiles(): Promise<void> {
  const names = await readdir(tmpdir()).catch(() => []);
  const abandoned = names.filter((name) => {
    const owner = OWNED_PROFILE.exec(name)?.[1];
    return owner !== undefined && !isRunning(Number(owner));
  });
  await Promise.all(abandoned.map((name) => removeProfile(join(tmpdir(), name), 0)));
}

export async function createProfile(): Promise<string> {
  void removeAbandonedProfiles();
  return mkdtemp(join(tmpdir(), `tekmil-${process.pid}-`));
}
