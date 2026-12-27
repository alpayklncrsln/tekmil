import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export type FirefoxProfile = { directory: string; name: string };

const readSections = (text: string): Record<string, string>[] =>
  text.split(/^\[/m).slice(1).map((section) => Object.fromEntries(section.split(/\r?\n/).slice(1).map((line) => /^([^=]+)=(.*)$/.exec(line)?.slice(1)).filter((entry) => entry !== undefined)));

export async function readFirefoxProfiles(dataDirectory: string): Promise<FirefoxProfile[]> {
  const text = await readFile(join(dataDirectory, "profiles.ini"), "utf8").catch(() => "");
  return readSections(text)
    .filter(({ Name, Path }) => Name && Path)
    .map(({ Name, Path, IsRelative }) => ({ name: Name!, directory: IsRelative === "0" ? Path! : join(dataDirectory, Path!) }))
    .filter(({ directory }) => existsSync(join(directory, "prefs.js")));
}
