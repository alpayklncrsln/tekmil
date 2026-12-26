import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import * as z from "zod";
import type { BrowserSelection } from "../browser/browser-choice.js";
import { BROWSER_NAMES } from "../browser/installed-browsers.js";

const milliseconds = z.int().min(0).max(120_000);

export const browserSelectionSchema = z.enum(["default", ...BROWSER_NAMES]);

export const settingsSchema = z.strictObject({
  browser: z.strictObject({
    name: browserSelectionSchema.default("default"),
    executablePath: z.string().default(""),
    headless: z.boolean().default(true),
    windowWidth: z.int().min(320).default(1280),
    windowHeight: z.int().min(240).default(900),
    extraArguments: z.array(z.string()).default([]),
  }).prefault({}),
  network: z.strictObject({
    blockedResources: z.array(z.enum(["image", "font", "media", "stylesheet"])).default([]),
    blockedUrls: z.array(z.string().min(1)).default([]),
  }).prefault({}),
  timing: z.strictObject({
    navigationTimeoutMs: milliseconds.default(15_000),
    elementTimeoutMs: milliseconds.default(5_000),
    waitTimeoutMs: milliseconds.default(10_000),
    pollIntervalMs: milliseconds.min(10).default(100),
    settleMs: milliseconds.default(100),
    viewStableMs: milliseconds.default(300),
    viewTimeoutMs: milliseconds.default(3_000),
  }).prefault({}),
  behavior: z.strictObject({
    nameMatching: z.enum(["exact", "contains"]).default("exact"),
    confirmDialogs: z.enum(["dismiss", "accept"]).default("dismiss"),
  }).prefault({}),
  report: z.strictObject({
    view: z.enum(["onFailure", "always", "never"]).default("onFailure"),
    viewMaxLength: z.int().min(200).default(6_000),
    maxChangedLines: z.int().min(0).default(6),
  }).prefault({}),
  timeline: z.strictObject({
    enabled: z.boolean().default(true),
    language: z.enum(["tr", "en"]).default("tr"),
    frameIntervalMs: milliseconds.min(50).default(300),
    frameQuality: z.int().min(1).max(100).default(60),
  }).prefault({}),
  control: z.strictObject({
    watchedStepDelayMs: milliseconds.default(1_500),
    viewerTimeoutMs: milliseconds.default(15_000),
    responseTimeoutMs: z.int().min(0).max(86_400_000).default(600_000),
  }).prefault({}),
});

export type Settings = z.infer<typeof settingsSchema>;

const DEFAULT_PATH = join(homedir(), ".tekmil", "config.json");

async function readSettingsFile(explicitPath?: string): Promise<any> {
  try {
    return JSON.parse((await readFile(explicitPath || DEFAULT_PATH, "utf8")).replace(/^\uFEFF/, ""));
  } catch (error) {
    if (!explicitPath && (error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

export async function loadSettings(explicitPath = process.env.TEKMIL_CONFIG): Promise<Settings> {
  const result = settingsSchema.safeParse(await readSettingsFile(explicitPath));
  if (!result.success) {
    throw new Error(`Invalid settings in ${explicitPath || DEFAULT_PATH}:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export async function saveBrowserSelection(name: BrowserSelection, explicitPath = process.env.TEKMIL_CONFIG): Promise<void> {
  const path = explicitPath || DEFAULT_PATH;
  const settings = await readSettingsFile(explicitPath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify({ ...settings, browser: { ...settings.browser, name, executablePath: "" } }, null, 2)}\n`);
}
