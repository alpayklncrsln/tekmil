import { cp, rm } from "node:fs/promises";
import { join } from "node:path";
import { EXTENSION_DIRECTORY, FIREFOX_EXTENSION_DIRECTORY } from "../src/browser/extension-link.js";

const SHARED_FILES = ["connect.html", "connect.js", "icons"];

await rm(FIREFOX_EXTENSION_DIRECTORY, { recursive: true, force: true });
await cp(join(EXTENSION_DIRECTORY, "firefox"), FIREFOX_EXTENSION_DIRECTORY, { recursive: true });
await Promise.all(SHARED_FILES.map((name) => cp(join(EXTENSION_DIRECTORY, name), join(FIREFOX_EXTENSION_DIRECTORY, name), { recursive: true })));
