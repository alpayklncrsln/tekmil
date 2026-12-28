import { spawn } from "node:child_process";

const OPENERS: Partial<Record<NodeJS.Platform, [string, ...string[]]>> = {
  win32: ["rundll32", "url.dll,FileProtocolHandler"],
  darwin: ["open"],
};

export function openAddress(address: string): void {
  const [command, ...parameters] = OPENERS[process.platform] ?? ["xdg-open"];
  spawn(command, [...parameters, address], { detached: true, stdio: "ignore", windowsHide: true }).on("error", () => {}).unref();
}
