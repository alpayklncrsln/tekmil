import { spawn } from "node:child_process";

export function runProgram(command: string, parameters: string[], input = ""): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, parameters, { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    let output = "";
    child.stdout.on("data", (part) => { output += part; });
    child.once("error", reject);
    child.once("close", (code) => (code === 0 ? resolve(output.trim()) : reject(new Error(`${command} ended with ${code}`))));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

export const runPowerShell = (script: string, input: string): Promise<string> =>
  runProgram("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference='Stop'; $given=[Console]::In.ReadToEnd().Trim(); ${script}`], input);
