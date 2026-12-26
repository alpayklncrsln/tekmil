import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const resolvePath = (relativePath: string) => fileURLToPath(new URL(relativePath, import.meta.url));

export const exampleSettingsPath = resolvePath("../../../tekmil.config.example.json");

export async function connectMcpClient(settingsPath = exampleSettingsPath) {
  const client = new Client({ name: "tekmil-test", version: "0.0.0" });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [resolvePath("../../src/main.js")],
    env: { ...getDefaultEnvironment(), TEKMIL_CONFIG: settingsPath },
  }));
  return {
    client,
    call: async (name: string, input: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: input });
      const text = (result.content as { text: string }[]).map((part) => part.text).join("\n");
      return { text, failed: result.isError === true };
    },
    close: () => client.close(),
  };
}
