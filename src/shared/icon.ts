import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EXTENSION_DIRECTORY } from "../browser/extension-link.js";

export const ICON_SIZE = "128x128";
export const ICON_TYPE = "image/png";
export const ICON_ADDRESS = `data:${ICON_TYPE};base64,${readFileSync(join(EXTENSION_DIRECTORY, "icons", "icon-128.png")).toString("base64")}`;
