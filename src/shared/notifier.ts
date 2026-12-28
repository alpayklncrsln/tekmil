import type { Settings } from "../config/settings.js";
import { runPowerShell, runProgram } from "./run-program.js";

const TITLE = "Tekmil";
const MAX_LENGTH = 400;
const SEND_TIMEOUT_MS = 10_000;
const WINDOWS_SENDER = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";
const WINDOWS_SCRIPT = `
$text=[Security.SecurityElement]::Escape([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($given)));
[void][Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime];
[void][Windows.Data.Xml.Dom.XmlDocument,Windows.Data.Xml.Dom,ContentType=WindowsRuntime];
$xml=New-Object Windows.Data.Xml.Dom.XmlDocument;
$xml.LoadXml("<toast><visual><binding template='ToastGeneric'><text>${TITLE}</text><text>$text</text></binding></visual></toast>");
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${WINDOWS_SENDER}').Show((New-Object Windows.UI.Notifications.ToastNotification $xml))`;

const SHOWN_BY: Partial<Record<NodeJS.Platform, (text: string) => Promise<string>>> = {
  win32: (text) => runPowerShell(WINDOWS_SCRIPT, Buffer.from(text, "utf8").toString("base64")),
  darwin: (text) => runProgram("osascript", ["-e", "on run argv", "-e", "display notification (item 1 of argv) with title (item 2 of argv)", "-e", "end run", text, TITLE]),
};

const showOnDesktop = (text: string) => (SHOWN_BY[process.platform] ?? ((shown: string) => runProgram("notify-send", ["--", TITLE, shown])))(text);

async function post(url: string, text: string): Promise<void> {
  const { ok, status } = await fetch(url, { method: "POST", body: text, headers: { "content-type": "text/plain; charset=utf-8" }, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
  if (!ok) throw new Error(`the address answered ${status}`);
}

export async function notify(lines: string[], { desktop, url }: Settings["notifications"]): Promise<string[]> {
  const full = lines.join("\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ");
  const text = full.length > MAX_LENGTH ? `${full.slice(0, MAX_LENGTH - 1)}…` : full;
  const sent = await Promise.allSettled([...(desktop ? [showOnDesktop(text)] : []), ...(url ? [post(url, text)] : [])]);
  return sent.flatMap((result) => (result.status === "rejected" ? [`notification failed: ${(result.reason as Error).message}`] : []));
}
