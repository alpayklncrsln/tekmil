import { randomUUID } from "node:crypto";
import type { BidiConnection } from "./bidi-connection.js";
import type { Commands } from "./firefox-tabs.js";

export class FirefoxExtensionFiles {
  private resources = new Map<string, string>();

  constructor(private connection: BidiConnection) {}

  readonly commands: Commands = {
    "Network.loadNetworkResource": async ({ url }) => {
      const { isSuccess, data } = await this.connection.send("tekmil.fetch", { url });
      if (!isSuccess) return { resource: { success: false } };
      const stream = randomUUID();
      this.resources.set(stream, data);
      return { resource: { success: true, stream } };
    },
    "IO.read": ({ handle }) => ({ data: this.resources.get(handle) ?? "", base64Encoded: true, eof: true }),
    "IO.close": ({ handle }) => { this.resources.delete(handle); },
  };
}
