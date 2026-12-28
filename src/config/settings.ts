import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import * as z from "zod";
import { AUTOMATIC, EXTENSION, parseConnectAddress } from "../browser/connect-address.js";
import { BROWSER_NAMES } from "../browser/installed-browsers.js";

const DEFAULT_SCREENS = {
  phone: { width: 390, height: 844, touch: true },
  tablet: { width: 820, height: 1180, touch: true },
};

const milliseconds = z.int().min(0).max(120_000);

export const browserSelectionSchema = z.enum(["default", ...BROWSER_NAMES]);

export const WATCH_PLACES = ["browser", "panel", "both"] as const;
export type WatchPlace = (typeof WATCH_PLACES)[number];

const jobPermissionSchema = z.enum(["run", "ask", "never"]);

export const settingsSchema = z.strictObject({
  browser: z.strictObject({
    name: browserSelectionSchema.default("default"),
    executablePath: z.string().default(""),
    connect: z.string().refine((address) => ["", EXTENSION, AUTOMATIC].includes(address) || parseConnectAddress(address), "Use \"extension\", \"auto\" or a debugging address on this computer, such as 127.0.0.1:9222").default(""),
    profile: z.string().default(""),
    userDataDirectory: z.string().default(""),
    watchIn: z.enum(["ask", ...WATCH_PLACES]).default("ask"),
    headless: z.boolean().default(true),
    windowWidth: z.int().min(320).default(1280),
    windowHeight: z.int().min(240).default(900),
    extraArguments: z.array(z.string()).default([]),
  }).prefault({}),
  screens: z.record(z.string().min(1), z.strictObject({
    width: z.int().min(200).max(8_000),
    height: z.int().min(200).max(8_000),
    touch: z.boolean().default(false),
  })).default(DEFAULT_SCREENS),
  network: z.strictObject({
    blockedResources: z.array(z.enum(["image", "font", "media", "stylesheet"])).default([]),
    allowedHosts: z.array(z.string().regex(/^(?:\*\.)?[a-z0-9.-]+$/i)).default([]),
    blockedUrls: z.array(z.string().min(1)).default([]),
    slow: z.strictObject({
      latencyMs: milliseconds.default(400),
      kilobytesPerSecond: z.int().min(1).default(50),
    }).prefault({}),
  }).prefault({}),
  timing: z.strictObject({
    navigationTimeoutMs: milliseconds.default(15_000),
    elementTimeoutMs: milliseconds.default(5_000),
    missingStableMs: milliseconds.default(2_000),
    waitTimeoutMs: milliseconds.default(10_000),
    pollIntervalMs: milliseconds.min(10).default(100),
    settleMs: milliseconds.default(100),
    loadGraceMs: milliseconds.default(1_000),
    viewStableMs: milliseconds.default(500),
    answerStableMs: milliseconds.default(1_000),
    lateAnswerMs: milliseconds.default(1_000),
    viewTimeoutMs: milliseconds.default(3_000),
  }).prefault({}),
  behavior: z.strictObject({
    nameMatching: z.enum(["exact", "contains"]).default("exact"),
    newTabs: z.enum(["follow", "ignore"]).default("follow"),
    allowScripts: z.boolean().default(true),
    confirmPayments: z.boolean().default(true),
    confirmDialogs: z.enum(["dismiss", "accept"]).default("dismiss"),
  }).prefault({}),
  report: z.strictObject({
    view: z.enum(["onFailure", "always", "never"]).default("onFailure"),
    viewMaxLength: z.int().min(200).default(6_000),
    maxChangedLines: z.int().min(0).default(6),
    maxFailedAttempts: z.int().min(1).default(20),
  }).prefault({}),
  errors: z.strictObject({
    enabled: z.boolean().default(true),
    maxReported: z.int().min(1).default(5),
    maxTextLength: z.int().min(40).default(200),
    pendingRequestWaitMs: milliseconds.default(1_000),
  }).prefault({}),
  parallel: z.strictObject({
    maxSessions: z.int().min(1).max(50).default(5),
    pages: z.int().min(1).max(10).default(4),
  }).prefault({}),
  files: z.strictObject({
    uploadDirectory: z.string().default(""),
    allowSecretUploads: z.boolean().default(false),
    downloadDirectory: z.string().default(""),
    downloadTimeoutMs: z.int().min(0).max(3_600_000).default(60_000),
  }).prefault({}),
  data: z.strictObject({
    directory: z.string().default(""),
  }).prefault({}),
  logins: z.strictObject({
    directory: z.string().default(""),
  }).prefault({}),
  references: z.strictObject({
    crossrefUrl: z.url().default("https://api.crossref.org"),
  }).prefault({}),
  reports: z.strictObject({
    directory: z.string().default(""),
  }).prefault({}),
  recording: z.strictObject({
    maxWidth: z.int().min(200).max(4_000).default(960),
    quality: z.int().min(1).max(100).default(60),
    maxTotalMegabytes: z.number().positive().max(100).default(8),
    maxVideoMegabytes: z.number().positive().max(500).default(50),
    maxAttempts: z.int().min(0).default(3),
  }).prefault({}),
  visual: z.strictObject({
    directory: z.string().default(""),
    tolerance: z.number().min(0).max(1).default(0.001),
  }).prefault({}),
  jobs: z.strictObject({
    directory: z.string().default(""),
    defaultPermission: jobPermissionSchema.default("run"),
    repair: z.boolean().default(true),
    historyDays: z.int().min(0).max(3_650).default(30),
    permissions: z.record(z.string(), jobPermissionSchema).default({}),
  }).prefault({}),
  notifications: z.strictObject({
    desktop: z.boolean().default(true),
    url: z.union([z.literal(""), z.url({ protocol: /^https?$/ })]).default(""),
  }).prefault({}),
  timeline: z.strictObject({
    enabled: z.boolean().default(true),
    language: z.enum(["tr", "en"]).default("tr"),
    pictures: z.enum(["asked", "always", "never"]).default("asked"),
    frameIntervalMs: milliseconds.min(50).default(300),
    frameQuality: z.int().min(1).max(100).default(60),
  }).prefault({}),
  control: z.strictObject({
    watchedStepDelayMs: milliseconds.default(1_500),
    viewerTimeoutMs: milliseconds.default(15_000),
    responseTimeoutMs: z.int().min(0).max(86_400_000).default(600_000),
    handBackMs: milliseconds.default(4_000),
  }).prefault({}),
}).refine(({ browser, network }) => !browser.connect || !(network.allowedHosts.length || browser.extraArguments.length), {
  path: ["browser", "connect"],
  message: "Cannot be combined with network.allowedHosts or browser.extraArguments: they only work in a browser that Tekmil starts itself",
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

export const saveBrowserSettings = (changes: Partial<Settings["browser"]>, explicitPath?: string): Promise<void> => saveSettings("browser", changes, explicitPath);

export async function saveSettings<K extends "browser" | "jobs">(section: K, changes: Partial<Settings[K]>, explicitPath = process.env.TEKMIL_CONFIG): Promise<void> {
  const path = explicitPath || DEFAULT_PATH;
  const settings = await readSettingsFile(explicitPath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify({ ...settings, [section]: { ...settings[section], ...changes } }, null, 2)}\n`);
}
